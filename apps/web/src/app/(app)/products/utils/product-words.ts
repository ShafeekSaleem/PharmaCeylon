import { DISPLAY_LOCALE } from "@pharmaceylon/shared";
import type { Product, ProductBarcode } from "../types";

/** Units people sell by, in the order a pharmacy meets them. */
export const SOLD_BY = [
  "Strip", "Tablet", "Capsule", "Bottle", "Tube", "Pack", "Box", "Sachet", "Inhaler", "Vial",
  "Ampoule", "Jar", "Tin", "Roll", "Pair", "Each",
] as const;

const SINGLE = new Set(["", "each", "unit", "units", "nos", "no", "pcs", "piece", "item"]);

/** "strip" for STRIP. Null when the product is sold one by one with no word for it. */
export function unitWord(unit: string | null | undefined): string | null {
  const word = unit?.trim().toLocaleLowerCase() ?? "";
  return SINGLE.has(word) ? null : word;
}

/** "per strip", or "each". */
export function perUnit(unit: string | null | undefined): string {
  const word = unitWord(unit);
  return word ? `per ${word}` : "each";
}

/** "strips", "boxes". Falls back to "units". */
export function unitPlural(unit: string | null | undefined): string {
  const word = unitWord(unit);
  if (!word) return "units";
  if (/(s|x|ch|sh)$/.test(word)) return /s$/.test(word) ? word : `${word}es`;
  return `${word}s`;
}

export function countUnits(n: number, unit: string | null | undefined): string {
  return `${n.toLocaleString(DISPLAY_LOCALE)} ${n === 1 ? (unitWord(unit) ?? "unit") : unitPlural(unit)}`;
}

/** What one of these holds, for "One strip holds 10 capsules". */
export function contentsWord(dosageForm: string | null | undefined): string {
  const form = dosageForm?.toLocaleLowerCase() ?? "";
  if (/capsule/.test(form)) return "capsules";
  if (/tablet|lozenge/.test(form)) return /lozenge/.test(form) ? "lozenges" : "tablets";
  return "pieces";
}

/** Only a unit that is opened to get at what is inside needs the question. */
export function holdsSeveral(unit: string): boolean {
  return ["strip", "blister", "pack", "box", "card"].includes(unit.trim().toLocaleLowerCase());
}

/** "Box of 10 strips" for a product bought ten strips at a time. */
export function boughtIn(
  product: Pick<Product, "unit"> & { unitsPerPack?: number | null; packLabel?: string | null },
): string {
  const units = product.unitsPerPack ?? 1;
  if (units <= 1) {
    const word = unitWord(product.unit);
    return word ? `Single ${unitPlural(product.unit)}` : "One at a time";
  }
  const label = product.packLabel?.trim();
  // "Box of 10" says how many but not of what; a name such as "Carton" says neither.
  if (!label) return `Box of ${units} ${unitPlural(product.unit)}`;
  if (new RegExp(`\\b${units}$`).test(label)) return `${label} ${unitPlural(product.unit)}`;
  return /\d/.test(label) ? label : `${label} of ${units} ${unitPlural(product.unit)}`;
}

/** "One strip · what the counter sells", "Box of 10 strips · adds 10 when scanned". */
export function barcodeSays(
  row: Pick<ProductBarcode, "quantity" | "label">,
  product: Pick<Product, "unit"> & { unitsPerPack?: number | null; packLabel?: string | null },
): { what: string; does: string } {
  if (row.quantity <= 1) {
    return { what: `One ${unitWord(product.unit) ?? "unit"}`, does: "what the counter sells" };
  }
  const what =
    row.label?.trim() ||
    (row.quantity === (product.unitsPerPack ?? 1)
      ? boughtIn(product)
      : `Pack of ${row.quantity} ${unitPlural(product.unit)}`);
  return { what, does: `adds ${row.quantity} when scanned` };
}

function same(a: string, b: string): boolean {
  return a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();
}

/** "Amoxicillin · GSK" under a product's name, without repeating the name. */
export function genericAndMaker(
  product: Pick<Product, "name" | "genericName" | "manufacturer" | "brandName">,
): string[] {
  const maker = product.manufacturer?.trim() || product.brandName?.trim() || "";
  const parts = [product.genericName?.trim() ?? "", maker];
  return parts.filter((part, i) => part && !same(part, product.name) && !parts.slice(0, i).some((p) => same(p, part)));
}

/** "strip of 10", or the pack size of something sold whole. */
export function soldAs(product: Pick<Product, "unit" | "unitHolds">): string | null {
  const word = unitWord(product.unit);
  if (!word) return null;
  return product.unitHolds && product.unitHolds > 1 ? `${word} of ${product.unitHolds}` : word;
}

/** A typed price, or null for an empty box. NaN is something that isn't a price. */
export function readPrice(text: string): number | null {
  const clean = text.replace(/,/g, "").trim();
  if (!clean) return null;
  return /^\d+(\.\d{1,2})?$/.test(clean) ? Number(clean) : Number.NaN;
}

/** A whole number typed in a box. Null when empty, NaN when it isn't one. */
export function readWhole(text: string): number | null {
  const clean = text.replace(/,/g, "").trim();
  if (!clean) return null;
  return /^\d+$/.test(clean) ? Number(clean) : Number.NaN;
}

/** The margin on a price, as a whole percent of it. */
export function marginOf(price: number | null, cost: number | null): number | null {
  if (price === null || cost === null || !(price > 0) || !(cost > 0)) return null;
  return Math.round(((price - cost) / price) * 100);
}

/** Codes come from a scanner or are typed from the pack: digits, six or more. */
export function looksLikeBarcode(text: string): boolean {
  return /^\d{6,18}$/.test(text.replace(/\s/g, ""));
}

/** "03 / 2028" to the last day of that month, as YYYY-MM-DD. Null when it isn't a month. */
export function expiryFromMonth(text: string): string | null {
  const match = /^\s*(\d{1,2})\s*[/.-]?\s*(\d{4}|\d{2})\s*$/.exec(text);
  if (!match) return null;
  const month = Number(match[1]);
  const year = match[2]!.length === 2 ? 2000 + Number(match[2]) : Number(match[2]);
  if (month < 1 || month > 12) return null;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, "0")}-${String(last).padStart(2, "0")}`;
}

/** Whether a month like "03 / 2020" is over, by this computer's calendar. */
export function isPastMonth(text: string, now = new Date()): boolean {
  const last = expiryFromMonth(text);
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  return last !== null && last.slice(0, 7) < month;
}

/** Puts the slash in while a month and year are typed. */
export function typeMonth(text: string, before: string): string {
  const digits = text.replace(/\D/g, "").slice(0, 6);
  if (digits.length < 2) return digits;
  // Deleting back over the slash has to be able to remove it.
  if (digits.length === 2) return text.length < before.length ? digits : `${digits} / `;
  return `${digits.slice(0, 2)} / ${digits.slice(2)}`;
}

/** Whether the OTC / Rx pill means anything for this product. */
export function isMedicineRow(
  product: Pick<Product, "registrationNo" | "requiresPrescription" | "isControlled" | "schedule" | "dosageForm">,
): boolean {
  return Boolean(
    product.registrationNo || product.requiresPrescription || product.isControlled || product.schedule || product.dosageForm,
  );
}
