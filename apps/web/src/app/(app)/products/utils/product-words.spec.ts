import { barcodeSays, boughtIn, countUnits, expiryFromMonth, perUnit, readPrice, typeMonth, unitPlural } from "./product-words";

it("names units as people say them", () => {
  expect(perUnit("STRIP")).toBe("per strip");
  expect(perUnit("EACH")).toBe("each");
  expect(unitPlural("Box")).toBe("boxes");
  expect(countUnits(1, "STRIP")).toBe("1 strip");
  expect(countUnits(1200, null)).toBe("1,200 units");
});

it("describes the buying pack and what a code adds", () => {
  const strip = { unit: "STRIP", unitsPerPack: 10, packLabel: "Box of 10" };
  expect(boughtIn(strip)).toBe("Box of 10 strips");
  expect(boughtIn({ unit: "Bottle", unitsPerPack: 24, packLabel: "Carton" })).toBe("Carton of 24 bottles");
  expect(boughtIn({ unit: "Bottle", unitsPerPack: 1, packLabel: null })).toBe("Single bottles");
  expect(barcodeSays({ quantity: 1, label: null }, strip)).toEqual({ what: "One strip", does: "what the counter sells" });
  expect(barcodeSays({ quantity: 10, label: null }, strip)).toEqual({ what: "Box of 10 strips", does: "adds 10 when scanned" });
});

it("reads a printed expiry month as its last day", () => {
  expect(expiryFromMonth("02/2028")).toBe("2028-02-29");
  expect(expiryFromMonth("3 / 28")).toBe("2028-03-31");
  expect(expiryFromMonth("13/2028")).toBeNull();
  expect(typeMonth("03", "0")).toBe("03 / ");
  expect(typeMonth("03 /", "03 / ")).toBe("03");
});

it("tells an empty price from one that can't be read", () => {
  expect(readPrice("")).toBeNull();
  expect(readPrice("1,250.5")).toBe(1250.5);
  expect(readPrice("12.345")).toBeNaN();
});
