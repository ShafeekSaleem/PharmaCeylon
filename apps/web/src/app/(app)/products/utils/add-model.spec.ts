import type { Product } from "../types";
import { addBody, addErrors, addForm, addTouched } from "./add-model";

const ready = { ...addForm("item", { name: "Wipes 72s", barcode: "4792018700459" }), categoryId: "baby", price: "620" };

describe("adding a product", () => {
  it("needs only a name, a category and a price", () => {
    expect(addErrors("item", ready, true)).toEqual({});
    expect(Object.keys(addErrors("item", addForm("item"), true))).toEqual(["name", "categoryId", "price"]);
    // Without permission to price, nobody is asked for one.
    expect(addErrors("item", { ...ready, price: "" }, false)).toEqual({});
  });

  it("needs an expiry and a cost once stock is counted", () => {
    const errors = addErrors("item", { ...ready, qty: "24" }, true);
    expect(errors).toMatchObject({ expiry: "Needed to count stock", cost: "Needed to count stock" });
    expect(addErrors("item", { ...ready, qty: "24", expiry: "03 / 2028", cost: "465" }, true)).toEqual({});
    expect(addErrors("item", { ...ready, expiry: "13 / 2028" }, true).expiry).toMatch(/Month and year/);
  });

  it("refuses a price over the NMRA maximum", () => {
    expect(addErrors("item", { ...ready, maximum: "600" }, true).price).toBe("Over the maximum, LKR 600.00");
  });

  it("fills in what the register knows and sends only what it doesn't", () => {
    const reference = { name: "Moxilen 500", dosageForm: "CAPSULES", packSize: "10X10'S", unit: null, maxRetailPrice: "520" } as Product;
    const form = addForm("register", { reference });
    expect(form).toMatchObject({ unit: "Strip", unitHolds: "10", maximum: "520.00" });
    const body = addBody("register", { ...form, categoryId: "a", price: "455" }, true);
    expect(body).toMatchObject({ sellingPrice: 455, maxRetailPrice: 520, unitHolds: 10, categoryIds: ["a"] });
    expect(body).not.toHaveProperty("name");
  });

  it("keeps medicine fields out of other items, and a controlled medicine on prescription", () => {
    expect(addBody("item", ready, true)).not.toHaveProperty("genericName");
    expect(addBody("medicine", { ...ready, isControlled: true }, true)).toMatchObject({ requiresPrescription: true });
  });

  it("doesn't count the guessed category as typing", () => {
    const start = addForm("item", { name: "Wipes" });
    expect(addTouched({ ...start, categoryId: "guess" }, start)).toBe(false);
    expect(addTouched({ ...start, price: "1" }, start)).toBe(true);
  });
});
