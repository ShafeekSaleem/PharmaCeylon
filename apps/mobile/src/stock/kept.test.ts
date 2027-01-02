import type { StockListResponse, StockListRow } from "../api/stock";
import { isKeptStockKey, keptMatches } from "./kept";

function row(productId: string, name: string, extra: Partial<StockListRow["product"]> = {}) {
  return {
    productId,
    product: { id: productId, name, genericName: null, brandName: null, strength: null, sku: null, ...extra },
  } as unknown as StockListRow;
}

const page = (items: StockListRow[]) =>
  ({ items, total: items.length, skip: 0, take: 30, expiryWarningDays: 90 }) as StockListResponse;

describe("kept stock (phone plan Phase 3, offline stock)", () => {
  it("keeps the browsing pages and counts, never searches", () => {
    expect(isKeptStockKey(["stock", "list", "b1", "all", "", 0])).toBe(true);
    expect(isKeptStockKey(["stock", "list", "b1", "low", "", 4])).toBe(true);
    expect(isKeptStockKey(["stock", "list", "b1", "all", "", 5])).toBe(false);
    expect(isKeptStockKey(["stock", "list", "b1", "all", "panadol", 0])).toBe(false);
    expect(isKeptStockKey(["stock", "counts", "b1"])).toBe(true);
    expect(isKeptStockKey(["stock", "product", "b1", "p1"])).toBe(false);
    expect(isKeptStockKey(["today"])).toBe(false);
  });

  it("finds every word in name, generic, brand, strength or SKU, once each", () => {
    const pages = [
      page([row("p1", "Panadol 500mg", { genericName: "Paracetamol" }), row("p2", "Amoxil", { strength: "250mg" })]),
      page([row("p1", "Panadol 500mg", { genericName: "Paracetamol" }), row("p3", "Calpol", { genericName: "Paracetamol", sku: "CAL-1" })]),
      undefined,
    ];
    expect(keptMatches(pages, "paracetamol").map((r) => r.productId)).toEqual(["p3", "p1"]);
    expect(keptMatches(pages, "amox 250").map((r) => r.productId)).toEqual(["p2"]);
    expect(keptMatches(pages, "cal-1").map((r) => r.productId)).toEqual(["p3"]);
    const scanned = [page([row("p4", "Vitamin C", { barcode: "4792024012345" })])];
    expect(keptMatches(scanned, "4792024012345").map((r) => r.productId)).toEqual(["p4"]);
    const boxed = [page([row("p5", "Zinc", { barcode: "479", barcodes: ["479", "14792024012342"] })])];
    expect(keptMatches(boxed, "14792024012342").map((r) => r.productId)).toEqual(["p5"]);
    expect(keptMatches(pages, "  ")).toEqual([]);
  });
});
