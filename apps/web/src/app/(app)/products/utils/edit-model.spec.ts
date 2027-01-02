import type { Product, ProductPrices } from "../types";
import { changeLine, changeWords, editBody, editErrors, editForm } from "./edit-model";

const product = {
  id: "p1", sku: "A1", name: "Amoxil", unit: "STRIP", unitsPerPack: 10, packLabel: "Box of 10", reorderLevel: 30,
  categories: [{ id: "c1", name: "Antibiotics", parentCategoryId: null }, { id: "c2", name: "Infections", parentCategoryId: null }],
  tags: [{ id: "t1", name: "Cold" }], imageUrl: null, isControlled: false, requiresPrescription: true, isActive: true,
  barcodes: [{ id: "b1", code: "4791", quantity: 1, label: null, isPrimary: true }],
} as unknown as Product;
const prices = {
  productId: "p1", unit: "STRIP", sellingPrice: "480.00", maxRetailPrice: "520.00", marginPercent: null, lastCost: null, set: null,
  branches: [
    { branchId: "k", branchName: "Kandy", ownPrice: null },
    { branchId: "c", branchName: "Colombo", ownPrice: "495.00" },
  ],
} as unknown as ProductPrices;
const saved = editForm(product, prices);

it("sees no change in a price typed without its cents", () => {
  const form = { ...saved, price: "480", branchPrices: { k: "", c: "495" } };
  expect(changeWords(form, saved)).toEqual([]);
  expect(editBody(form, saved, product)).toEqual({ body: {}, prices: null });
});

it("sends only what changed, and says it in words", () => {
  const form = { ...saved, price: "498", reorderLevel: "40", branchPrices: { k: "", c: "" } };
  expect(changeLine(changeWords(form, saved))).toBe("Price and reorder level changed");
  expect(editBody(form, saved, product)).toEqual({
    body: { reorderLevel: 40 },
    // An emptied branch box goes back to the price for every branch.
    prices: { applyTo: "stock", sellingPrice: 498, branchPrices: [{ branchId: "c", sellingPrice: null }] },
  });
});

it("keeps the other categories when the main one changes", () => {
  expect(editBody({ ...saved, categoryId: "c3" }, saved, product).body).toEqual({ categoryIds: ["c3", "c2"] });
});

it("stages barcodes for the same save", () => {
  const form = {
    ...saved, removedBarcodes: ["b1"], addedBarcodes: [{ code: "9999", quantity: 10, label: null, moveHere: true }],
  };
  expect(editBody(form, saved, product).body).toEqual({
    barcodeChanges: { remove: ["b1"], add: [{ code: "9999", quantity: 10, moveHere: true }] },
  });
});

it("refuses a price over the maximum, at every branch or one of them", () => {
  const errors = editErrors({ ...saved, price: "530", branchPrices: { k: "521", c: "495" } }, saved);
  expect(errors.price).toBe("Over the NMRA maximum, LKR 520.00");
  expect(errors.branch).toEqual({ k: "Over the NMRA maximum, LKR 520.00" });
});

it("shortens a long list of changes", () => {
  expect(changeLine(["name", "price", "category", "tags"])).toBe("Name, price and 2 more changed");
});
