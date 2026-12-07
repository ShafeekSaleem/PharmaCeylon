import { describe, expect, it } from "@jest/globals";
import type { CatalogProduct } from "../../shared/ipc-contract";
import {
  durationText,
  longOpenShiftHours,
  readRecentSold,
  recentProducts,
  rememberSold,
  RECENT_SOLD_KEY,
} from "./sell-empty-model";

const product = (productId: string): CatalogProduct => ({
  productId,
  name: productId,
  sku: null,
  barcode: null,
  strength: null,
  unit: null,
  unitPrice: "1.00",
  available: 1,
  needsPharmacist: false,
  requiresPrescription: false,
  isControlled: false,
});

describe("recently sold products", () => {
  it("puts the sale's products first, once each, and keeps the newest few", () => {
    expect(rememberSold(["a", "b", "c"], ["c", "d", "d"])).toEqual([
      "c",
      "d",
      "a",
      "b",
    ]);
    expect(rememberSold(["a", "b", "c"], ["x"], 3)).toEqual(["x", "a", "b"]);
  });

  it("shows only products still on the catalog, in the remembered order", () => {
    const catalog = [product("a"), product("b"), product("c")];
    expect(
      recentProducts(catalog, ["c", "gone", "a"]).map((p) => p.productId),
    ).toEqual(["c", "a"]);
  });

  it("reads nothing from a missing or damaged copy", () => {
    expect(readRecentSold(null)).toEqual([]);
    expect(readRecentSold({ getItem: () => "{oops" })).toEqual([]);
    expect(readRecentSold({ getItem: () => '["a", 3, "b"]' })).toEqual([
      "a",
      "b",
    ]);
    expect(RECENT_SOLD_KEY).toBe("pos.sell.recent-sold");
  });
});

describe("a shift open too long", () => {
  const opened = "2026-12-06T08:00:00.000Z";
  it("is quiet through a normal day and counts the hours after it", () => {
    expect(
      longOpenShiftHours(opened, new Date("2026-12-06T20:59:00.000Z")),
    ).toBeNull();
    expect(
      longOpenShiftHours(opened, new Date("2026-12-06T21:00:00.000Z")),
    ).toBe(13);
    expect(
      longOpenShiftHours(opened, new Date("2026-12-07T10:30:00.000Z")),
    ).toBe(26);
    expect(longOpenShiftHours("not a date", new Date())).toBeNull();
  });

  it("says how long in days and hours", () => {
    expect(durationText(13)).toBe("13 hours");
    expect(durationText(25)).toBe("1 day 1 hour");
    expect(durationText(48)).toBe("2 days");
  });
});
