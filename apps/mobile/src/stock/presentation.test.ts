import type { ProductStockResponse, StockBatch, StockListRow, StockProduct } from "../api/stock";
import { formatMoney } from "../ui/format";
import {
  batchRow,
  elsewhereText,
  emptyStockText,
  formIcon,
  heldUnits,
  otherBranchLabel,
  pageRangeText,
  productLine,
  sheetSubtitle,
  sortOtherBranches,
  stockNote,
  stockTag,
  unitWord,
} from "./presentation";

const product = (over: Partial<StockProduct> = {}): StockProduct => ({
  id: "p1",
  sku: "SKU1",
  name: "Co-amoxiclav 625 mg",
  genericName: "Amoxicillin and clavulanic acid",
  brandName: null,
  strength: "625 mg",
  dosageForm: "Tablet",
  unit: "tablet",
  packLabel: "2 x 7",
  reorderLevel: 50,
  isControlled: false,
  requiresPrescription: true,
  ...over,
});

const row = (over: Partial<StockListRow> = {}): StockListRow => ({
  productId: "p1",
  qtyOnHand: 22,
  availableQty: 18,
  quarantinedQty: 4,
  reservedQty: 0,
  expiredQty: 0,
  stockStatus: "low",
  reorderGap: 32,
  batchCount: 2,
  nearExpiryBatchCount: 0,
  nextExpiry: null,
  lastSoldAt: null,
  otherBranches: [],
  product: product(),
  ...over,
});

const batch = (over: Partial<StockBatch> = {}): StockBatch => ({
  id: "b1",
  batchNo: "B-2311",
  expiryDate: "2027-02-01T00:00:00.000Z",
  sellingPrice: "98.00",
  qtyOnHand: 12,
  availableQty: 12,
  quarantinedQty: 0,
  reservedQty: 0,
  daysToExpiry: 47,
  expired: false,
  nearExpiry: false,
  isQuarantined: false,
  needsExpiryReview: false,
  ...over,
});

describe("Stock presentation (Dec 15, option 2)", () => {
  it("names the unit for a count", () => {
    expect(unitWord("tablet", 18)).toBe("tablets");
    expect(unitWord("tablet", 1)).toBe("tablet");
    expect(unitWord("ml", 100)).toBe("ml");
    expect(unitWord(null, 3)).toBe("units");
    expect(unitWord("each", 1)).toBe("unit");
  });

  it("puts form, strength and pack on one line", () => {
    expect(productLine(product())).toBe("Tablet · 625 mg · 2 x 7");
    expect(productLine(product({ strength: null, packLabel: " " }))).toBe("Tablet");
  });

  it("picks an icon by the product's form", () => {
    expect(formIcon("Syrup")).toBe("droplet");
    expect(formIcon("Inhaler")).toBe("wind");
    expect(formIcon("Tablet")).toBe("package");
    expect(formIcon(null)).toBe("package");
  });

  it("tags out, low, expiring and in stock", () => {
    expect(stockTag(row({ stockStatus: "out" }))).toEqual({ tone: "danger", text: "Out of stock" });
    expect(stockTag(row())).toEqual({ tone: "warn", text: "Low · reorder at 50" });
    expect(
      stockTag(
        row({ stockStatus: "ok", nearExpiryBatchCount: 1, nextExpiry: "2027-01-05T00:00:00.000Z" }),
        "Asia/Colombo",
      ),
    ).toEqual({ tone: "warn", text: "Expires 5 Jan" });
    expect(stockTag(row({ stockStatus: "ok" }))).toEqual({ tone: "ok", text: "In stock" });
  });

  it("names the two branches with the most to sell", () => {
    expect(
      elsewhereText([
        { branchId: "g", name: "Galle", available: 140 },
        { branchId: "k", name: "Kandy", available: 60 },
        { branchId: "n", name: "Negombo", available: 5 },
      ]),
    ).toBe("Also at Galle 140 · Kandy 60");
    expect(elsewhereText([{ branchId: "g", name: "Galle", available: 0 }])).toBeNull();
  });

  it("says why a list is empty", () => {
    expect(emptyStockText("all", "amox")).toBe("No products match “amox”.");
    expect(emptyStockText("out", "")).toBe("Nothing is out of stock.");
  });

  it("names the rows on a page between Previous and Next", () => {
    expect(pageRangeText(0, 30, 1284)).toBe("1–30 of 1,284");
    expect(pageRangeText(1260, 24, 1284)).toBe("1,261–1,284 of 1,284");
    expect(pageRangeText(0, 12, 12)).toBeNull();
  });

  it("marks prescription and controlled products in the sheet", () => {
    expect(sheetSubtitle(product())).toBe(
      "Tablet · 625 mg · 2 x 7 · Amoxicillin and clavulanic acid · Prescription",
    );
    expect(sheetSubtitle(product({ isControlled: true, genericName: null }))).toBe(
      "Tablet · 625 mg · 2 x 7 · Controlled",
    );
  });

  const detail = (over: Partial<ProductStockResponse> = {}) => ({
    product: product(),
    stockStatus: "low" as const,
    totals: {
      onHand: 22,
      available: 18,
      quarantined: 4,
      reserved: 0,
      expired: 0,
      incoming: 0,
      onOrder: 0,
    },
    batches: [batch()],
    otherBranches: [
      { branchId: "g", name: "Galle Fort", code: "GF", onHand: 64, available: 64 },
      { branchId: "k", name: "Kandy", code: "KY", onHand: 0, available: 0 },
    ],
    ...over,
  });

  it("writes the sheet's note", () => {
    expect(stockNote(detail())).toEqual({
      tone: "warn",
      text: "32 under the reorder level of 50.",
    });
    expect(stockNote(detail({ stockStatus: "out" }))).toEqual({
      tone: "danger",
      text: "None left to sell here. Galle Fort has 64.",
    });
    expect(stockNote(detail({ stockStatus: "out", otherBranches: [] }))?.text).toBe(
      "None left to sell here. No other branch you can see has any.",
    );
    expect(
      stockNote(
        detail({
          stockStatus: "ok",
          batches: [
            batch({ nearExpiry: true, availableQty: 40, expiryDate: "2027-01-05T00:00:00.000Z" }),
          ],
        }),
        "Asia/Colombo",
      ),
    ).toEqual({
      tone: "warn",
      text: "40 tablets in batch B-2311 expire on 5 Jan 2027. Sell them first.",
    });
    expect(stockNote(detail({ stockStatus: "ok" }))).toBeNull();
  });

  it("counts held units and draws each batch", () => {
    expect(heldUnits(detail().totals)).toBe(4);
    expect(batchRow(batch(), "Asia/Colombo")).toEqual({
      no: "B-2311",
      expiry: "1 Feb 2027",
      soon: false,
      qty: "12",
      price: formatMoney(98),
      status: null,
    });
    expect(batchRow(batch({ isQuarantined: true })).status).toBe("Held");
    expect(batchRow(batch({ expired: true })).status).toBe("Expired");
  });

  it("lists other branches with the most first", () => {
    const sorted = sortOtherBranches([
      { name: "Kandy", available: 0 },
      { name: "Galle", available: 64 },
      { name: "Akurana", available: 0 },
    ]);
    expect(sorted.map((branch) => otherBranchLabel(branch))).toEqual([
      "Galle · 64",
      "Akurana · none",
      "Kandy · none",
    ]);
  });
});
