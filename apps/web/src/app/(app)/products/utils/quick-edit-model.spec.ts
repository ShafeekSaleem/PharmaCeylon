import type { QuickEditRow } from "../types";
import { bringUpToDate, changeOf, percentPrice, refusalField, review, rowProblems, typeInto, type Drafts } from "./quick-edit-model";

const row = (id: string, over: Partial<QuickEditRow> = {}) =>
  ({ id, name: id, sellingPrice: "480", maxRetailPrice: null, reorderLevel: 30, barcode: "4791045211181", ...over }) as QuickEditRow;
const none: Drafts = new Map();

describe("quick edit", () => {
  it("counts only what means something new", () => {
    let drafts = typeInto(none, row("a"), "price", "480");
    drafts = typeInto(drafts, row("b"), "price", "498");
    expect(review(drafts).changed.map((d) => d.row.id)).toEqual(["b"]);
    expect(changeOf(drafts.get("b")!)).toEqual({ productId: "b", sellingPrice: 498, priceWas: 480 });
  });

  it("holds back a row that needs fixing and lets the others go", () => {
    let drafts = typeInto(none, row("a", { maxRetailPrice: "228" }), "price", "235");
    drafts = typeInto(drafts, row("b"), "reorder", "40");
    const result = review(drafts);
    expect(result.toFix).toBe(1);
    expect(result.ready.map((d) => d.row.id)).toEqual(["b"]);
    expect(rowProblems(drafts.get("a")!, result.twice).price).toBe("Over the maximum, 228.00");
  });

  it("catches a price cleared, a price of nothing and one code on two rows", () => {
    expect(rowProblems(typeInto(none, row("a"), "price", "").get("a")!, new Set()).price).toBe("Needs a price");
    expect(rowProblems(typeInto(none, row("a"), "price", "0").get("a")!, new Set()).price).toBe("Not a price");
    let drafts = typeInto(none, row("a"), "barcode", "4792018700459");
    drafts = typeInto(drafts, row("b"), "barcode", "4792018700459");
    expect(review(drafts).ready).toEqual([]);
  });

  it("keeps the price that was on the screen when a row loads again, until the server says it moved", () => {
    const draft = typeInto(none, row("a"), "price", "498").get("a")!;
    const now = row("a", { sellingPrice: "490", reorderLevel: 12 });
    expect(changeOf(bringUpToDate(draft, now))).toMatchObject({ sellingPrice: 498, priceWas: 480 });
    expect(bringUpToDate(draft, now).row.reorderLevel).toBe(12);
    const refused = { field: "price" as const, message: "It moved", code: "PRICE_MOVED" };
    expect(changeOf(bringUpToDate({ ...draft, refused }, now))).toMatchObject({ priceWas: 490 });
    // Saved already, though its answer never came back.
    expect(review(new Map([["a", bringUpToDate(draft, row("a", { sellingPrice: "498" }))]])).changed).toEqual([]);
  });

  it("puts a refusal beside the box it is about", () => {
    expect(refusalField("BARCODE_TAKEN", { productId: "a", sellingPrice: 1, barcode: "1" })).toBe("barcode");
    expect(refusalField("PRICE_MOVED", { productId: "a", sellingPrice: 1 })).toBe("price");
    expect(refusalField(null, { productId: "a", reorderLevel: 1 })).toBe("reorder");
  });
});

describe("change prices by %", () => {
  it("rounds to what the shop charges, never the wrong way or to nothing", () => {
    expect(percentPrice(121, 5, 1)).toBe(127);
    expect(percentPrice(121, 5, 0)).toBe(127.05);
    expect(percentPrice(12, 2, 10)).toBe(12.24);
    expect(percentPrice(3, -10, 5)).toBe(2.7);
  });
});
