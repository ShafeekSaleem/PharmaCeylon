import { dispensedLabel, type PrescriptionDispensing } from "./prescription-people";

const sale = (fields: Partial<PrescriptionDispensing> = {}): PrescriptionDispensing => ({
  saleId: "s", invoiceNo: "INV-1", status: "posted", dispensedAt: "2026-11-05T10:00:00.000Z",
  dispensedBy: { id: "p", fullName: "Dilshan W", slmcNumber: "PH-1" }, ...fields,
});

it("says 'Not yet' when nothing was dispensed", () => {
  expect(dispensedLabel(0, undefined)).toEqual({ main: "Not yet", detail: null });
});

it("names the dispenser and their SLMC number, or says what wasn't recorded", () => {
  expect(dispensedLabel(1, sale()).detail).toBe("Last INV-1 · Dilshan W · SLMC PH-1");
  expect(dispensedLabel(2, sale({ dispensedBy: { id: "p", fullName: "Dilshan W", slmcNumber: null } })).detail)
    .toBe("Last INV-1 · Dilshan W · no registration recorded");
  expect(dispensedLabel(3, sale({ dispensedBy: null })).detail).toBe("Last INV-1 · Dispenser not recorded");
  expect(dispensedLabel(3, sale()).main).toBe("3 times");
});

it("says when the latest sale was refunded (review on #285)", () => {
  expect(dispensedLabel(1, sale({ status: "refunded" })).detail).toBe("Last INV-1 · refunded · Dilshan W · SLMC PH-1");
  expect(dispensedLabel(1, sale({ status: "partially_refunded" })).detail).toContain("· partly refunded ·");
});
