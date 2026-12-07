import { stockChipFor } from "./stock-chips";
import {
  expiryCell,
  heldLine,
  levelLine,
  levelPercent,
  nextStep,
  otherBranchesCell,
  productSubline,
  unitWord,
} from "./stock-row-display";
import type { StockRow } from "./types";

function row(overrides: Partial<StockRow> = {}, product: Partial<StockRow["product"]> = {}): StockRow {
  return {
    productId: "p1",
    qtyOnHand: 22,
    availableQty: 12,
    quarantinedQty: 0,
    reservedQty: 10,
    expiredQty: 0,
    stockStatus: "low",
    reorderGap: 38,
    batchCount: 2,
    nearExpiryBatchCount: 0,
    expiredBatchCount: 0,
    expiryReviewBatchCount: 0,
    lastMovementAt: null,
    lastMovementType: null,
    nextExpiry: "2027-03-14",
    otherBranches: [],
    ...overrides,
    product: {
      id: "p1",
      sku: "SKU1",
      name: "KLORAXIN",
      barcode: null,
      genericName: null,
      brandName: null,
      reorderLevel: 50,
      isControlled: false,
      requiresPrescription: true,
      isActive: true,
      unit: "TAB",
      imageUrl: null,
      dosageForm: "Tablet",
      strength: "250 mg",
      categories: [],
      tags: [],
      ...product,
    },
  };
}

describe("Inventory row wording", () => {
  it("names the form and how it is sold", () => {
    expect(productSubline(row().product)).toBe("Tablet 250 mg · Rx");
    expect(productSubline(row({}, { isControlled: true }).product)).toBe("Tablet 250 mg · Controlled");
    expect(
      productSubline(row({}, { dosageForm: null, strength: null, packLabel: "Tube 20 g", requiresPrescription: false }).product),
    ).toBe("Tube 20 g · OTC");
  });

  it("writes units the way the counter does", () => {
    expect(unitWord("TAB", 12)).toBe("tabs");
    expect(unitWord("Bottle", 1)).toBe("bottle");
    expect(unitWord("BOX", 3)).toBe("boxes");
    expect(unitWord("mL", 3)).toBe("mL");
    expect(unitWord(null, 3)).toBe("units");
  });

  it("fills the level bar against the reorder level", () => {
    expect(levelPercent(0, 10)).toBe(4);
    expect(levelPercent(14, 20)).toBe(70);
    expect(levelPercent(90, 20)).toBe(100);
    expect(levelPercent(5, 0)).toBe(100);
  });

  it("mentions on hand only when it differs from what can be sold", () => {
    expect(levelLine(row())).toBe("Reorder at 50 · 22 on hand");
    expect(levelLine(row({ qtyOnHand: 12 }))).toBe("Reorder at 50");
  });

  it("says why units are held back", () => {
    expect(heldLine(row())).toBe("10 reserved");
    expect(heldLine(row({ reservedQty: 0, quarantinedQty: 6, expiredQty: 2 }))).toBe("6 quarantined · 2 expired");
    expect(heldLine(row({ reservedQty: 0 }))).toBeNull();
  });

  it("puts an expired batch before the next expiry", () => {
    expect(expiryCell(row({ expiredBatchCount: 1 }))).toMatchObject({ text: "Expired batch", tone: "late" });
    expect(expiryCell(row({ nearExpiryBatchCount: 1, nextExpiry: "2026-12-25" })).tone).toBe("soon");
    expect(expiryCell(row())).toMatchObject({ tone: "plain", batches: "2 batches" });
    expect(expiryCell(row({ batchCount: 0, nextExpiry: null }))).toEqual({
      text: "No batches here",
      tone: "plain",
      batches: null,
    });
    expect(expiryCell(row({ nextExpiry: null })).text).toBe("No sellable batch");
  });

  it("names the branch with the most to sell", () => {
    expect(otherBranchesCell(row())).toEqual({ name: "None in stock", detail: null });
    expect(
      otherBranchesCell(
        row({
          otherBranches: [
            { branchId: "b1", name: "Colombo", available: 120 },
            { branchId: "b2", name: "Galle", available: 4 },
          ],
        }),
      ),
    ).toEqual({ name: "Colombo", detail: "120 · +1 more" });
  });

  it("offers one next step", () => {
    expect(nextStep(row({ expiredBatchCount: 1 }), { canOrder: true })?.label).toBe("Review expired");
    expect(nextStep(row(), { canOrder: true })).toEqual({
      label: "Add to order",
      href: "/purchasing?productId=p1&action=create-po",
    });
    expect(nextStep(row(), { canOrder: false })?.label).toBe("View batches");
    expect(nextStep(row({ stockStatus: "out", batchCount: 0 }), { canOrder: false })).toBeNull();
  });

  it("asks another branch that has some before ordering (#205 Phase 4)", () => {
    const helped = row({
      stockStatus: "out",
      otherBranches: [{ branchId: "b2", name: "Colombo — Main", available: 40 }],
    });
    expect(nextStep(helped, { canOrder: true, canRequest: true })).toEqual({ label: "Request transfer", request: true });
    // Without the right to request, ordering is still the step.
    expect(nextStep(helped, { canOrder: true, canRequest: false })?.label).toBe("Add to order");
    // Nobody else has any: order it.
    expect(nextStep(row({ stockStatus: "out" }), { canOrder: true, canRequest: true })?.label).toBe("Add to order");
    // Already asked: say who, and offer nothing twice.
    expect(nextStep(helped, { canOrder: true, canRequest: true, askedBranch: "Colombo — Main" })).toEqual({
      label: "Asked Colombo",
      asked: true,
    });
    // An expired batch on the shelf still comes first.
    expect(nextStep({ ...helped, expiredBatchCount: 1 }, { canOrder: true, canRequest: true })?.label).toBe(
      "Review expired",
    );
  });
});

describe("stock chips", () => {
  it("fills the chip that describes the filter, or none", () => {
    expect(stockChipFor("all", "all")).toBe("all");
    expect(stockChipFor("low", "all")).toBe("low");
    expect(stockChipFor("all", "expired")).toBe("expired");
    expect(stockChipFor("ok", "all")).toBeNull();
    expect(stockChipFor("all", "expiry_review")).toBeNull();
    expect(stockChipFor("low", "expired")).toBeNull();
  });
});
