import {
  prescriptionEndByRule,
  type CosignableOperation,
  type PharmacistCosign,
  type SignedOperationBody,
} from "@pharmaceylon/shared";
import type {
  ApproverView,
  CheckPrescription,
  CustomerView,
  PrescriptionView,
  RecordPrescription,
} from "../../shared/ipc-contract";
import { ApiError, type ApiSession } from "../api/api-client";
import type { SignedCommandService } from "../terminal/signed-commands";
import {
  ActionFailure,
  type TerminalService,
} from "../terminal/terminal-service";

type RawCustomer = { id: string; fullName: string; phone: string | null };

type RawPrescription = {
  id: string;
  rxNumber: string;
  patientName: string;
  doctorName: string;
  issuedOn: string;
  validUntil: string | null;
  /** From here on, absent from an older server. */
  validUntilSource?: "recorded" | "rule" | null;
  expired?: boolean;
  cancelled?: { at: string } | null;
  revision?: number;
  checkedBy?: { fullName: string } | null;
  customerId: string | null;
  customer: { fullName: string } | null;
};

type RawApprover = { id: string; fullName: string; hasPosPin: boolean };

const day = (iso: string) => iso.slice(0, 10);

/** This counter's calendar day: the pharmacy's own. */
function localDay(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The server says whether it has ended; worked out here only for one just recorded, whose receipt
 * carries ids alone. Either way its last day is still good. */
export function toPrescription(raw: RawPrescription, now: Date): PrescriptionView {
  const today = localDay(now);
  return {
    prescriptionId: raw.id,
    rxNumber: raw.rxNumber,
    patientName: raw.patientName,
    doctorName: raw.doctorName,
    issuedOn: day(raw.issuedOn),
    validUntil: raw.validUntil ? day(raw.validUntil) : null,
    validByRule: raw.validUntilSource === "rule",
    expired: raw.expired ?? (raw.validUntil !== null && day(raw.validUntil) < today),
    cancelled: Boolean(raw.cancelled),
    checked: Boolean(raw.checkedBy),
    checkedByName: raw.checkedBy?.fullName || null,
    revision: raw.revision ?? null,
    customerId: raw.customerId,
    customerName: raw.customer?.fullName ?? null,
  };
}

export const toCustomer = (raw: RawCustomer): CustomerView => ({
  customerId: raw.id,
  fullName: raw.fullName,
  phone: raw.phone,
});

/** The signed command's refusals, said for a prescription at the counter. */
function refusal(error: unknown, doing: "record" | "check"): unknown {
  const checking = doing === "check";
  // The server's own message is the generic "Terminal authorization failed".
  if (error instanceof ApiError && error.code === "PHARMACIST_REQUIRED")
    return new ActionFailure(
      "PHARMACIST_REQUIRED",
      `${checking ? "Checking" : "Recording"} a prescription needs a pharmacist with a current SLMC registration at this branch. Choose them and ask for their PIN, or ask them to switch in at this counter and ${checking ? "check" : "record"} it.`,
    );
  if (error instanceof ApiError && error.code === "APPROVER_NOT_QUALIFIED")
    return new ActionFailure(
      "APPROVER_NOT_QUALIFIED",
      "This pharmacist has no current SLMC registration at this branch, so they can't co-sign the prescription. Nothing was saved.",
    );
  // Spent, expired or for different details: a fresh co-sign is asked for, never reused.
  if (error instanceof ApiError && error.code === "COSIGN_INVALID")
    return new ActionFailure(
      "COSIGN_INVALID",
      "The pharmacist's co-sign has expired or was for different details. Ask for their PIN again. Nothing was saved.",
    );
  // Without a signed-in counter session, a cashier recording alone is refused the grant.
  if (error instanceof ApiError && error.code === "PERMISSION_DENIED")
    return new ActionFailure(
      "PERMISSION_DENIED",
      checking
        ? "You can't check prescriptions yourself. Choose a registered pharmacist and ask for their PIN."
        : "You can't record prescriptions yourself. Choose a registered pharmacist and ask for their PIN.",
    );
  if (error instanceof ActionFailure && error.code === "COMMAND_UNCERTAIN")
    return new ActionFailure(
      "COMMAND_UNCERTAIN",
      checking
        ? "The server did not answer, so the check may have been saved. Confirm the unconfirmed action, then open the prescription again."
        : "The server did not answer, so the prescription may have been saved. Confirm the unconfirmed action, then search for the prescription instead of recording it again.",
    );
  return error;
}

/**
 * Prescription capture and co-sign lookups for checkout at the counter. Everything goes to the
 * server as the signed-in person. Recording a prescription is a signed clinical command: the
 * signed-in person needs `prescriptions.create` and a current SLMC registration at the branch, or
 * `sales.pos_use` and a registered pharmacist's PIN co-sign.
 * The checkout itself decides who may dispense controlled items and verifies the co-signer's PIN
 * and registration. Nothing here is cached on disk; patient details stay on the server (the
 * signed envelope kept until its receipt arrives is the exception).
 */
export class DispensingService {
  constructor(
    private readonly deps: {
      api: ApiSession;
      terminal: TerminalService;
      commands: SignedCommandService;
      now?: () => Date;
    },
  ) {}

  /** The pharmacy's rule as last read, to show the end date of one recorded without its own. */
  private validityMonths: number | null = null;

  private now() {
    return (this.deps.now ?? (() => new Date()))();
  }

  private branchId() {
    const current = this.deps.terminal.current();
    if (!current)
      throw new ActionFailure(
        "NOT_SIGNED_IN",
        "Sign in at this counter first.",
      );
    return current.identity.branchId;
  }

  async customers(q: string): Promise<CustomerView[]> {
    const branchId = this.branchId();
    const rows = await this.deps.api.request<RawCustomer[]>(
      "GET",
      `/customers?${new URLSearchParams({ q, take: "20" })}`,
      { branchId },
    );
    return rows.map(toCustomer);
  }

  async customer(customerId: string): Promise<CustomerView> {
    const branchId = this.branchId();
    return toCustomer(
      await this.deps.api.request<RawCustomer>(
        "GET",
        `/customers/${customerId}`,
        { branchId },
      ),
    );
  }

  async prescriptions(filter: {
    q?: string;
    customerId?: string;
  }): Promise<PrescriptionView[]> {
    const branchId = this.branchId();
    const params = new URLSearchParams({ take: "20" });
    if (filter.q) params.set("q", filter.q);
    if (filter.customerId) params.set("customerId", filter.customerId);
    const rows = await this.deps.api.request<RawPrescription[]>(
      "GET",
      `/prescriptions?${params}`,
      { branchId },
    );
    const now = this.now();
    return rows.map((r) => toPrescription(r, now));
  }

  async prescription(prescriptionId: string): Promise<PrescriptionView> {
    const branchId = this.branchId();
    return toPrescription(
      await this.deps.api.request<RawPrescription>(
        "GET",
        `/prescriptions/${prescriptionId}`,
        { branchId },
      ),
      this.now(),
    );
  }

  /**
   * Signed, so the server checks an SLMC registration (P1 #47): the signed-in person's own, or with
   * `coSign` a registered pharmacist's. Their PIN goes once to the server, which checks it and issues
   * a single-use co-sign for exactly this prescription; the signed command carries only its ID.
   * The PIN is not kept, signed or logged.
   */
  async record(input: RecordPrescription): Promise<PrescriptionView> {
    // The adapter takes every key, trimmed text, and null rather than blank.
    const text = (value: string | undefined) => value?.trim() || null;
    const body = {
      rxNumber: null,
      patientName: input.patientName.trim(),
      doctorName: input.doctorName.trim(),
      doctorRegNo: text(input.doctorRegNo),
      issuedOn: input.issuedOn,
      validUntil: input.validUntil ?? null,
      customerId: input.customerId ?? null,
      notes: text(input.notes),
    };
    const { result } = await this.clinical("POST /api/v1/prescriptions", body, input.coSign, "record");
    const ruled =
      body.validUntil === null && this.validityMonths
        ? prescriptionEndByRule(body.issuedOn, this.validityMonths)
        : null;
    // The receipt carries ids only; the rest is what was signed.
    return toPrescription(
      {
        id: result.prescriptionId,
        rxNumber: result.rxNumber,
        patientName: body.patientName,
        doctorName: body.doctorName,
        issuedOn: body.issuedOn,
        validUntil: body.validUntil ?? ruled,
        validUntilSource: ruled ? "rule" : "recorded",
        // Recording it is a pharmacist's check: the command is refused without one.
        checkedBy: { fullName: "" },
        revision: 1,
        customerId: body.customerId,
        customer: null,
      },
      this.now(),
    );
  }

  /** A registered pharmacist confirms a recorded prescription matches the paper. Signed and
   * co-signed the same way as recording one. */
  async check(input: CheckPrescription): Promise<PrescriptionView> {
    await this.clinical(
      "POST /api/v1/prescriptions/:id/check",
      { prescriptionId: input.prescriptionId, revision: input.revision },
      input.coSign,
      "check",
    );
    return this.prescription(input.prescriptionId);
  }

  /** Read when the form opens. An older server has no such rule: the field stays empty. */
  async rules(): Promise<{ validityMonths: number | null }> {
    const branchId = this.branchId();
    try {
      const rules = await this.deps.api.request<{ validityMonths: number }>("GET", "/prescriptions/rules", { branchId });
      this.validityMonths = rules.validityMonths;
    } catch (error) {
      // An older server reads "rules" as a prescription's id and refuses it.
      if (!(error instanceof ApiError) || error.uncertain || error.status >= 500) throw error;
      this.validityMonths = null;
    }
    return { validityMonths: this.validityMonths };
  }

  /**
   * One signed clinical command: with `coSign`, the pharmacist's PIN goes once to the server, which
   * issues a single-use co-sign for exactly this body, and the command carries only its id.
   */
  private async clinical<O extends CosignableOperation>(
    operation: O,
    body: SignedOperationBody[O],
    coSign: RecordPrescription["coSign"],
    doing: "record" | "check",
  ) {
    try {
      let pharmacistEvidenceId: string | null = null;
      if (coSign) {
        const current = this.deps.terminal.current();
        if (!current) throw new ActionFailure("NOT_SIGNED_IN", "Sign in at this counter first.");
        const cosign = await this.deps.api.request<PharmacistCosign>("POST", "/terminal-commands/pharmacist-cosigns", {
          branchId: current.identity.branchId,
          body: {
            workSessionId: current.staff.workSessionId,
            operation,
            body,
            pharmacistUserId: coSign.approverUserId,
            pin: coSign.pin,
          },
        });
        pharmacistEvidenceId = cosign.pharmacistEvidenceId;
      }
      return await this.deps.commands.execute(operation, body, null, pharmacistEvidenceId);
    } catch (error) {
      throw refusal(error, doing);
    }
  }

  async approvers(): Promise<ApproverView[]> {
    const branchId = this.branchId();
    const rows = await this.deps.api.request<RawApprover[]>(
      "GET",
      "/sales/pos/approvers",
      { branchId },
    );
    return rows.map((r) => ({
      userId: r.id,
      fullName: r.fullName,
      hasPin: r.hasPosPin,
    }));
  }
}
