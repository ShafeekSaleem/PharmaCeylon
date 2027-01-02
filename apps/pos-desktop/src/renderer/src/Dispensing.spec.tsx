/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { createRef } from "react";
import { ids, renderWithKeys, stubPos } from "../test/harness";
import { PrescriptionSheet } from "./Dispensing";
import { KeyScope } from "./keymap";

const recorded = {
  prescriptionId: "00000000-0000-4000-8000-0000000000f1",
  rxNumber: "RX-00042",
  patientName: "Nimal Perera",
  doctorName: "Dr Silva",
  issuedOn: "2026-11-04",
  validUntil: null as string | null,
  validByRule: false,
  expired: false,
  cancelled: false,
  checked: true,
  checkedByName: null as string | null,
  revision: 1 as number | null,
  customerId: null,
  customerName: null,
};

let pos: Record<string, jest.Mock>;
let onPrescription: jest.Mock;
let linked: typeof recorded | null = null;

beforeEach(() => {
  linked = null;
  pos = stubPos({
    prescriptionRules: async () => ({ ok: true, value: { validityMonths: 3 } }),
    listApprovers: async () => ({
      ok: true,
      value: [{ userId: ids.ben, fullName: "Dilshan Wickramasinghe", hasPin: true }],
    }),
  });
  onPrescription = jest.fn();
});
afterEach(cleanup);

async function renderSheet() {
  renderWithKeys(
    <KeyScope active>
      <PrescriptionSheet
        rxLines={[{ productId: ids.ana, name: "Amoxicillin 500mg Capsules", qty: 21, unit: "caps" }]}
        hasControlled={false}
        customer={null}
        prescription={linked}
        approverId=""
        pin=""
        refusal={null}
        refusedApproverIds={[]}
        pinRef={createRef<HTMLInputElement>()}
        totalText="2,718.50"
        onPrescription={onPrescription}
        onApprover={() => undefined}
        onPin={() => undefined}
        onHold={() => undefined}
        onClose={() => undefined}
        onContinue={() => undefined}
      />
    </KeyScope>,
  );
  await act(async () => undefined);
  if (linked) return;
  fireEvent.change(screen.getByLabelText("Patient"), { target: { value: "Nimal Perera" } });
  fireEvent.change(screen.getByLabelText("Doctor"), { target: { value: "Dr Silva" } });
}

const save = async (name: RegExp) => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
};

describe("recording a prescription at the counter", () => {
  it("records with a registered pharmacist's PIN, sent once with the details and then cleared", async () => {
    pos.recordPrescription = jest.fn(async () => ({ ok: true, value: recorded }));
    await renderSheet();
    fireEvent.click(screen.getByRole("button", { name: /Dilshan Wickramasinghe/ }));
    const save_ = screen.getByRole("button", { name: /Co-sign and save/ });
    expect(save_).toHaveProperty("disabled", true);
    const pin = screen.getByLabelText("Dilshan Wickramasinghe's PIN to record the prescription") as HTMLInputElement;
    fireEvent.change(pin, { target: { value: "73a5190" } });
    expect(pin.value).toBe("735190");
    await save(/Co-sign and save/);
    expect(pos.recordPrescription).toHaveBeenCalledWith(
      expect.objectContaining({
        patientName: "Nimal Perera",
        doctorName: "Dr Silva",
        coSign: { approverUserId: ids.ben, pin: "735190" },
      }),
    );
    expect(onPrescription).toHaveBeenCalledWith(recorded);
  });

  it("records as the signed-in person by default, with no co-sign", async () => {
    pos.recordPrescription = jest.fn(async () => ({ ok: true, value: recorded }));
    await renderSheet();
    await save(/Save prescription/);
    expect(pos.recordPrescription.mock.calls[0]![0]).not.toHaveProperty("coSign");
  });

  it("explains PHARMACIST_REQUIRED and offers a pharmacist's co-sign or a hold", async () => {
    pos.recordPrescription = jest.fn(async () => ({
      ok: false,
      error: { code: "PHARMACIST_REQUIRED", message: "Recording a prescription needs a pharmacist." },
    }));
    await renderSheet();
    await save(/Save prescription/);
    expect(screen.getByRole("alert").textContent).toMatch(/ask for their PIN/);
    fireEvent.click(screen.getByRole("button", { name: "Choose a pharmacist" }));
    expect(document.activeElement?.textContent).toMatch(/Dilshan Wickramasinghe/);
    expect(screen.getByRole("button", { name: /Hold this sale/ })).toBeTruthy();
  });

  it("marks a co-signer without a registration, and asks for the PIN again after any refusal", async () => {
    pos.recordPrescription = jest.fn(async () => ({
      ok: false,
      error: { code: "APPROVER_NOT_QUALIFIED", message: "This pharmacist can't co-sign the prescription." },
    }));
    await renderSheet();
    fireEvent.click(screen.getByRole("button", { name: /Dilshan Wickramasinghe/ }));
    fireEvent.change(screen.getByLabelText(/PIN to record/), { target: { value: "1234" } });
    await save(/Co-sign and save/);
    expect(screen.getByRole("alert").textContent).toMatch(/can't co-sign the prescription/);
    expect(screen.getByText("No current SLMC registration at this branch")).toBeTruthy();
    expect((screen.getByLabelText(/PIN to record/) as HTMLInputElement).value).toBe("");
    expect(screen.getByRole("button", { name: /Co-sign and save/ })).toHaveProperty("disabled", true);
  });
});

describe("the end date", () => {
  const field = () => screen.getByLabelText(/^Valid until/) as HTMLInputElement;
  const sent = () => pos.recordPrescription!.mock.calls[0]![0] as Record<string, unknown>;

  it("starts at the pharmacy's rule, follows the issue date and isn't sent as the doctor's", async () => {
    pos.recordPrescription = jest.fn(async () => ({ ok: true, value: recorded }));
    await renderSheet();
    fireEvent.change(screen.getByLabelText("Issued on"), { target: { value: "2026-11-30" } });
    expect(field().value).toBe("2027-02-28");
    expect(screen.getByText("pharmacy rule, 3 months")).toBeTruthy();
    await save(/Save prescription/);
    expect(sent()).not.toHaveProperty("validUntil");
  });

  it("sends the doctor's own date once someone enters it", async () => {
    pos.recordPrescription = jest.fn(async () => ({ ok: true, value: recorded }));
    await renderSheet();
    fireEvent.change(field(), { target: { value: "2099-01-31" } });
    expect(screen.queryByText(/pharmacy rule/)).toBeNull();
    await save(/Save prescription/);
    expect(sent()).toMatchObject({ validUntil: "2099-01-31" });
  });

  it("leaves it empty with the rule off or on an older server, and warns about one already over", async () => {
    pos.prescriptionRules = jest.fn(async () => ({ ok: true, value: { validityMonths: null } }));
    await renderSheet();
    expect(field().value).toBe("");
    fireEvent.change(screen.getByLabelText("Issued on"), { target: { value: "2020-01-01" } });
    fireEvent.change(field(), { target: { value: "2020-02-01" } });
    expect(screen.getByText(/It has already ended/)).toBeTruthy();
  });
});

describe("one no pharmacist has checked", () => {
  const unchecked = { ...recorded, checked: false, revision: 2 };

  it("is checked with the pharmacist's PIN, for the details on screen", async () => {
    const checked = { ...unchecked, checked: true, checkedByName: "Dilshan Wickramasinghe" };
    pos.checkPrescription = jest.fn(async () => ({ ok: true, value: checked }));
    linked = unchecked;
    await renderSheet();
    await save(/Check it/);
    fireEvent.change(screen.getByLabelText("Dilshan Wickramasinghe's PIN to check the prescription"), {
      target: { value: "735190" },
    });
    await save(/It matches the paper/);
    expect(pos.checkPrescription).toHaveBeenCalledWith({
      prescriptionId: unchecked.prescriptionId,
      revision: 2,
      coSign: { approverUserId: ids.ben, pin: "735190" },
    });
    expect(onPrescription).toHaveBeenCalledWith(checked);
  });

  it("says why a check was refused and asks for the PIN again", async () => {
    pos.checkPrescription = jest.fn(async () => ({
      ok: false,
      error: { code: "PRESCRIPTION_CHANGED", message: "Someone corrected this prescription while you had it open." },
    }));
    linked = unchecked;
    await renderSheet();
    await save(/Check it/);
    fireEvent.change(screen.getByLabelText(/PIN to check/), { target: { value: "735190" } });
    await save(/It matches the paper/);
    expect(screen.getByRole("alert").textContent).toMatch(/corrected this prescription/);
    expect((screen.getByLabelText(/PIN to check/) as HTMLInputElement).value).toBe("");
  });

  it("offers no check once it was checked, or when it can't be dispensed anyway", async () => {
    linked = { ...recorded, checkedByName: "Dilshan Wickramasinghe" };
    await renderSheet();
    expect(screen.queryByRole("button", { name: /Check it/ })).toBeNull();
    expect(screen.getByText("Checked by Dilshan Wickramasinghe")).toBeTruthy();
    cleanup();
    linked = { ...unchecked, cancelled: true };
    await renderSheet();
    expect(screen.queryByRole("button", { name: /Check it/ })).toBeNull();
    expect(screen.getByText(/Cancelled, so it can't be dispensed/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Continue to payment/ })).toHaveProperty("disabled", true);
  });
});
