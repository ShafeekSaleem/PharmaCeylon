import { randomUUID } from "node:crypto";
import { ApiError, type ApiSession } from "../api/api-client";
import type { SignedCommandService } from "../terminal/signed-commands";
import {
  ActionFailure,
  type TerminalService,
} from "../terminal/terminal-service";
import { DispensingService, toPrescription } from "./dispensing";

const branchId = randomUUID();
const workSessionId = randomUUID();
const now = new Date("2026-11-01T10:00:00.000Z");

const rx = (validUntil: string | null) => ({
  id: randomUUID(),
  rxNumber: "RX-00012",
  patientName: "Nimal Perera",
  doctorName: "Silva",
  issuedOn: "2026-10-20T00:00:00.000Z",
  validUntil,
  customerId: null,
  customer: null,
});

function service(
  reply: (path: string, opts: { body?: unknown }) => unknown,
  execute: (operation: string, body: unknown, approval: unknown, pharmacistEvidenceId: unknown) => unknown = () => {
    throw new Error("no signed command expected");
  },
) {
  const calls: { method: string; path: string; branchId?: string; body?: unknown }[] = [];
  const api = {
    request: async (
      method: string,
      path: string,
      opts: { body?: unknown; branchId?: string } = {},
    ) => {
      calls.push({ method, path, branchId: opts.branchId, ...(opts.body === undefined ? {} : { body: opts.body }) });
      return reply(path, opts);
    },
  };
  const signedIn = { current: () => ({ identity: { branchId }, staff: { workSessionId } }) };
  const commands = { execute: jest.fn(async (...args: [string, unknown, unknown, unknown]) => execute(...args)) };
  return {
    calls,
    commands,
    dispensing: new DispensingService({
      api: api as unknown as ApiSession,
      terminal: signedIn as unknown as TerminalService,
      commands: commands as unknown as SignedCommandService,
      now: () => now,
    }),
  };
}

describe("DispensingService", () => {
  it("marks a prescription expired from the day after validUntil, as the server does", () => {
    expect(toPrescription(rx("2026-11-01T00:00:00.000Z"), now).expired).toBe(false);
    expect(toPrescription(rx("2026-10-31T00:00:00.000Z"), now).expired).toBe(true);
    // The server's own word wins: it knows the pharmacy's rule and time zone.
    expect(toPrescription({ ...rx("2026-12-31T00:00:00.000Z"), expired: true }, now).expired).toBe(true);
    expect(toPrescription(rx(null), now)).toMatchObject({
      expired: false,
      issuedOn: "2026-10-20",
      validUntil: null,
    });
  });

  it("searches a customer's prescriptions at the counter's branch", async () => {
    const customerId = randomUUID();
    const { dispensing, calls } = service(() => [rx(null)]);
    const [found] = await dispensing.prescriptions({ customerId });
    expect(found).toMatchObject({ rxNumber: "RX-00012", patientName: "Nimal Perera" });
    expect(calls[0]).toEqual({
      method: "GET",
      path: `/prescriptions?take=20&customerId=${customerId}`,
      branchId,
    });
  });

  it("lists co-signers with whether they have a PIN", async () => {
    const approverId = randomUUID();
    const { dispensing, calls } = service(() => [
      { id: approverId, fullName: "Pharmacist", hasPosPin: false },
    ]);
    await expect(dispensing.approvers()).resolves.toEqual([
      { userId: approverId, fullName: "Pharmacist", hasPin: false },
    ]);
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(["GET /sales/pos/approvers"]);
  });

  describe("recording a prescription (signed clinical command)", () => {
    const prescriptionId = randomUUID();
    const customerId = randomUUID();
    const recorded = {
      result: {
        type: "prescription.recorded",
        prescriptionId,
        rxNumber: "RX-00031",
        pharmacistRegistrationId: randomUUID(),
      },
    };

    it("signs every key, blanks as null, never through the unsigned browser route", async () => {
      const { dispensing, calls, commands } = service(
        () => {
          throw new Error("no plain request expected");
        },
        () => recorded,
      );
      await expect(
        dispensing.record({
          patientName: "Nimal Perera",
          doctorName: "Silva",
          doctorRegNo: "",
          issuedOn: "2026-10-20",
          validUntil: "2026-10-31",
          customerId,
        }),
      ).resolves.toEqual({
        prescriptionId,
        rxNumber: "RX-00031",
        patientName: "Nimal Perera",
        doctorName: "Silva",
        issuedOn: "2026-10-20",
        validUntil: "2026-10-31",
        validByRule: false,
        // Lapsed already: the same boundary as a prescription read from the server.
        expired: true,
        cancelled: false,
        checked: true,
        checkedByName: null,
        revision: 1,
        customerId,
        customerName: null,
      });
      expect(commands.execute).toHaveBeenCalledWith(
        "POST /api/v1/prescriptions",
        {
          rxNumber: null,
          patientName: "Nimal Perera",
          doctorName: "Silva",
          doctorRegNo: null,
          issuedOn: "2026-10-20",
          validUntil: "2026-10-31",
          customerId,
          notes: null,
        },
        null,
        null,
      );
      expect(calls).toEqual([]);
    });

    it("gets a registered pharmacist's co-sign with their PIN first, then signs only its ID", async () => {
      const approverUserId = randomUUID();
      const pharmacistEvidenceId = randomUUID();
      const { dispensing, calls, commands } = service(
        () => ({ pharmacistEvidenceId, pharmacistUserId: approverUserId, pharmacistRegistrationId: randomUUID(),
          expiresAt: now.getTime() + 300_000 }),
        () => recorded,
      );
      await expect(
        dispensing.record({
          patientName: "Nimal Perera",
          doctorName: "Silva",
          issuedOn: "2026-10-20",
          coSign: { approverUserId, pin: "735190" },
        }),
      ).resolves.toMatchObject({ prescriptionId, rxNumber: "RX-00031" });
      const body = {
        rxNumber: null,
        patientName: "Nimal Perera",
        doctorName: "Silva",
        doctorRegNo: null,
        issuedOn: "2026-10-20",
        validUntil: null,
        customerId: null,
        notes: null,
      };
      // The co-sign covers exactly the body that is then signed.
      expect(calls).toEqual([
        {
          method: "POST",
          path: "/terminal-commands/pharmacist-cosigns",
          branchId,
          body: {
            workSessionId,
            operation: "POST /api/v1/prescriptions",
            body,
            pharmacistUserId: approverUserId,
            pin: "735190",
          },
        },
      ]);
      expect(commands.execute).toHaveBeenCalledWith("POST /api/v1/prescriptions", body, null, pharmacistEvidenceId);
      // The PIN is in no signed command.
      expect(JSON.stringify(commands.execute.mock.calls)).not.toContain("735190");
    });

    it("explains a co-signer without a registration or a stale co-sign, and sends no command after a wrong PIN", async () => {
      const coSign = { approverUserId: randomUUID(), pin: "000000" };
      const input = { patientName: "Nimal", doctorName: "Silva", issuedOn: "2026-10-20", coSign };
      const wrong = new ApiError(403, "APPROVER_PIN_INCORRECT", "Incorrect pharmacist PIN");
      const pin = service(() => {
        throw wrong;
      });
      await expect(pin.dispensing.record(input)).rejects.toBe(wrong);
      expect(pin.commands.execute).not.toHaveBeenCalled();
      const unqualified = service(() => {
        throw new ApiError(403, "APPROVER_NOT_QUALIFIED", "Terminal authorization failed");
      });
      await expect(unqualified.dispensing.record(input)).rejects.toMatchObject({
        code: "APPROVER_NOT_QUALIFIED",
        message: expect.stringContaining("can't co-sign the prescription"),
      });
      const stale = service(
        () => ({ pharmacistEvidenceId: randomUUID() }),
        () => {
          throw new ApiError(403, "COSIGN_INVALID", "Terminal authorization failed");
        },
      );
      await expect(stale.dispensing.record(input)).rejects.toMatchObject({
        code: "COSIGN_INVALID",
        message: expect.stringContaining("Ask for their PIN again"),
      });
    });

    it("says who can record it when the signed-in person isn't a registered pharmacist", async () => {
      const { dispensing } = service(
        () => undefined,
        () => {
          throw new ApiError(403, "PHARMACIST_REQUIRED", "Terminal authorization failed");
        },
      );
      const refusal = dispensing.record({
        patientName: "Nimal Perera",
        doctorName: "Silva",
        issuedOn: "2026-10-20",
      });
      await expect(refusal).rejects.toBeInstanceOf(ActionFailure);
      await expect(refusal).rejects.toMatchObject({
        code: "PHARMACIST_REQUIRED",
        message: expect.stringContaining("ask for their PIN"),
      });
    });

    it("warns that an unanswered command may have saved it, and passes other refusals through", async () => {
      const uncertain = service(
        () => undefined,
        () => {
          throw new ActionFailure("COMMAND_UNCERTAIN", "The server did not answer.");
        },
      );
      await expect(
        uncertain.dispensing.record({ patientName: "Nimal", doctorName: "Silva", issuedOn: "2026-10-20" }),
      ).rejects.toMatchObject({
        code: "COMMAND_UNCERTAIN",
        message: expect.stringContaining("may have been saved"),
      });
      const hours = new ApiError(403, "OUTSIDE_OPERATING_HOURS", "Closed");
      const closed = service(
        () => undefined,
        () => {
          throw hours;
        },
      );
      await expect(
        closed.dispensing.record({ patientName: "Nimal", doctorName: "Silva", issuedOn: "2026-10-20" }),
      ).rejects.toBe(hours);
    });
  });

  it("shows the rule's end date on one recorded without its own, and sends none", async () => {
    const { dispensing, commands } = service(
      (path) => (path === "/prescriptions/rules" ? { validityMonths: 3 } : undefined),
      () => ({ result: { type: "prescription.recorded", prescriptionId: randomUUID(), rxNumber: "RX-1" } }),
    );
    await expect(dispensing.rules()).resolves.toEqual({ validityMonths: 3 });
    await expect(
      dispensing.record({ patientName: "Nimal", doctorName: "Silva", issuedOn: "2026-10-20" }),
    ).resolves.toMatchObject({ validUntil: "2027-01-20", validByRule: true, expired: false });
    expect(commands.execute.mock.calls[0]![1]).toMatchObject({ validUntil: null });
  });

  it("does without the rule on an older server, which takes the address for an id", async () => {
    const { dispensing } = service(() => {
      throw new ApiError(400, "BAD_REQUEST", "Validation failed (uuid is expected)");
    });
    await expect(dispensing.rules()).resolves.toEqual({ validityMonths: null });
  });

  it("checks a recorded prescription with a co-sign for exactly that version, then reads it again", async () => {
    const prescriptionId = randomUUID();
    const approverUserId = randomUUID();
    const pharmacistEvidenceId = randomUUID();
    const { dispensing, calls, commands } = service(
      (path) =>
        path === "/terminal-commands/pharmacist-cosigns"
          ? { pharmacistEvidenceId }
          : { ...rx(null), id: prescriptionId, revision: 2, checkedBy: { fullName: "Anjali" } },
      () => ({ result: {} }),
    );
    const body = { prescriptionId, revision: 2 };
    await expect(
      dispensing.check({ ...body, coSign: { approverUserId, pin: "735190" } }),
    ).resolves.toMatchObject({ prescriptionId, checked: true, checkedByName: "Anjali" });
    expect(calls[0]!.body).toMatchObject({ operation: "POST /api/v1/prescriptions/:id/check", body });
    expect(commands.execute).toHaveBeenCalledWith("POST /api/v1/prescriptions/:id/check", body, null, pharmacistEvidenceId);
  });

  it("refuses when nobody is signed in", async () => {
    const api = { request: jest.fn() };
    const dispensing = new DispensingService({
      api: api as unknown as ApiSession,
      terminal: { current: () => null } as unknown as TerminalService,
      commands: {} as SignedCommandService,
    });
    await expect(dispensing.approvers()).rejects.toMatchObject({ code: "NOT_SIGNED_IN" });
    expect(api.request).not.toHaveBeenCalled();
  });
});
