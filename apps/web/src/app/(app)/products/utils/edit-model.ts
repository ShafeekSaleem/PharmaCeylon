import type { PriceChanges } from "../api/products-api";
import type { Product, ProductBarcode, ProductPrices } from "../types";
import { holdsSeveral, readPrice, readWhole } from "./product-words";

/** A code staged in the form: nothing is saved until Save is pressed. */
export type StagedBarcode = { code: string; quantity: number; label: string | null; moveHere: boolean };

/** Plain text boxes that save under their own name. */
const TEXT_FIELDS = [
  "manufacturer", "brandName", "genericName", "dosageForm", "strength", "unit", "packSize", "packType",
  "packLabel", "storage", "shelfLife", "taxCategory", "registrationNo", "schedule", "regType", "dossierNo",
  "countryOfOrigin", "localAgent",
] as const;
export type TextField = (typeof TEXT_FIELDS)[number];

export type EditForm = Record<TextField, string> & {
  name: string;
  sku: string;
  price: string;
  maximum: string;
  /** Empty: the branch uses the price for every branch. */
  branchPrices: Record<string, string>;
  applyTo: "stock" | "deliveries";
  removedBarcodes: string[];
  addedBarcodes: StagedBarcode[];
  reorderLevel: string;
  unitHolds: string;
  unitsPerPack: string;
  registrationDate: string;
  categoryId: string;
  tagIds: string[];
  imageUrl: string | null;
  isControlled: boolean;
  requiresPrescription: boolean;
  isActive: boolean;
};

const typed = (price: string | null | undefined) => (price ? Number(price).toFixed(2) : "");

export function editForm(product: Product, prices: ProductPrices | null): EditForm {
  const text = Object.fromEntries(TEXT_FIELDS.map((key) => [key, product[key] ?? ""])) as Record<TextField, string>;
  return {
    ...text,
    name: product.name,
    sku: product.sku,
    price: typed(prices?.sellingPrice ?? product.sellingPrice),
    maximum: typed(prices?.maxRetailPrice ?? product.maxRetailPrice),
    branchPrices: Object.fromEntries((prices?.branches ?? []).map((b) => [b.branchId, typed(b.ownPrice)])),
    applyTo: "stock",
    removedBarcodes: [],
    addedBarcodes: [],
    reorderLevel: String(product.reorderLevel ?? 0),
    unitHolds: product.unitHolds ? String(product.unitHolds) : "",
    unitsPerPack: String(product.unitsPerPack ?? 1),
    registrationDate: product.registrationDate ? product.registrationDate.slice(0, 10) : "",
    categoryId: product.categories?.[0]?.id ?? "",
    tagIds: (product.tags ?? []).map((t) => t.id),
    imageUrl: product.imageUrl,
    isControlled: product.isControlled,
    requiresPrescription: product.requiresPrescription || product.isControlled,
    isActive: product.isActive,
  };
}

/** What each changed part is called in "Price and reorder level changed". */
const CHANGE_WORDS: Array<[keyof EditForm, string]> = [
  ["name", "name"], ["price", "price"], ["branchPrices", "price"], ["maximum", "NMRA maximum"],
  ["manufacturer", "maker"], ["brandName", "brand"], ["genericName", "generic name"],
  ["reorderLevel", "reorder level"], ["categoryId", "category"],
  ["unit", "how it is sold"], ["unitHolds", "how it is sold"],
  ["unitsPerPack", "buying pack"], ["packLabel", "buying pack"],
  ["isControlled", "how it may be sold"], ["requiresPrescription", "how it may be sold"],
  ["registrationNo", "registration"], ["registrationDate", "registration"], ["regType", "registration"],
  ["schedule", "schedule"], ["dossierNo", "registration"], ["countryOfOrigin", "country"], ["localAgent", "local agent"],
  ["dosageForm", "form"], ["strength", "strength"], ["packSize", "pack size"], ["packType", "pack type"],
  ["storage", "storage"], ["shelfLife", "shelf life"], ["taxCategory", "tax category"],
  ["tagIds", "tags"], ["imageUrl", "photo"], ["isActive", "selling"],
];

const NUMBERS = new Set<keyof EditForm>(["price", "maximum", "reorderLevel", "unitHolds", "unitsPerPack"]);

function changed(key: keyof EditForm, form: EditForm, saved: EditForm): boolean {
  const a = form[key];
  const b = saved[key];
  if (NUMBERS.has(key)) return !sameNumber(String(a), String(b));
  if (typeof a === "string" && typeof b === "string") return a.trim() !== b.trim();
  if (Array.isArray(a) && Array.isArray(b)) return [...a].sort().join() !== [...b].sort().join();
  if (key === "branchPrices") {
    const own = form.branchPrices;
    return Object.keys(own).some((id) => !sameNumber(own[id] ?? "", saved.branchPrices[id] ?? ""));
  }
  return a !== b;
}

/** "480" and "480.00" are one price; an empty box is not zero. */
function sameNumber(a: string, b: string): boolean {
  const left = a.replace(/,/g, "").trim();
  const right = b.replace(/,/g, "").trim();
  return left === right || (left !== "" && right !== "" && Number(left) === Number(right));
}

export function isChanged(key: keyof EditForm, form: EditForm, saved: EditForm): boolean {
  return changed(key, form, saved);
}

/** The changed parts in words, each once, in the order the form shows them. */
export function changeWords(form: EditForm, saved: EditForm): string[] {
  const words = CHANGE_WORDS.filter(([key]) => changed(key, form, saved)).map(([, word]) => word);
  if (form.removedBarcodes.length || form.addedBarcodes.length) words.push("barcodes");
  return [...new Set(words)];
}

/** "Price and reorder level changed". */
export function changeLine(words: string[]): string {
  if (words.length === 0) return "Nothing changed yet";
  const shown = words.length > 3 ? [...words.slice(0, 2), `${words.length - 2} more`] : words;
  const line = shown.length === 1 ? shown[0]! : `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}`;
  return `${line.charAt(0).toUpperCase()}${line.slice(1)} changed`;
}

export type EditErrors = Partial<Record<keyof EditForm, string>> & { branch?: Record<string, string> };

function priceProblem(text: string, maximum: number | null): string | null {
  const price = readPrice(text);
  if (price === null) return null;
  if (Number.isNaN(price) || price <= 0) return "Enter a price like 120 or 120.50";
  if (maximum !== null && price > maximum) return `Over the NMRA maximum, LKR ${maximum.toFixed(2)}`;
  return null;
}

export function editErrors(form: EditForm, saved: EditForm): EditErrors {
  const errors: EditErrors = {};
  if (!form.name.trim()) errors.name = "Give the product a name";
  const maximum = readPrice(form.maximum);
  if (maximum !== null && !(maximum > 0)) errors.maximum = "Enter a price like 520 or 520.50";
  const limit = maximum !== null && maximum > 0 ? maximum : null;
  const price = priceProblem(form.price, limit);
  if (price) errors.price = price;
  else if (!form.price.trim() && saved.price) errors.price = "A product keeps its price. Change it, or stop selling the product.";
  const branch: Record<string, string> = {};
  for (const [id, text] of Object.entries(form.branchPrices)) {
    const problem = priceProblem(text, limit);
    if (problem) branch[id] = problem;
  }
  if (Object.keys(branch).length) errors.branch = branch;
  if (Number.isNaN(readWhole(form.reorderLevel))) errors.reorderLevel = "Enter a whole number";
  const holds = readWhole(form.unitHolds);
  if (holdsSeveral(form.unit) && holds !== null && !(holds > 0)) errors.unitHolds = "Enter a whole number, 1 or more";
  const pack = readWhole(form.unitsPerPack);
  if (pack === null || !(pack > 0)) errors.unitsPerPack = "Enter a whole number, 1 or more";
  return errors;
}

/** The one request that saves every change: details, prices and barcodes together. */
export function editBody(
  form: EditForm, saved: EditForm, product: Product,
): { body: Record<string, unknown>; prices: PriceChanges | null } {
  const has = (key: keyof EditForm) => changed(key, form, saved);
  const body: Record<string, unknown> = {};
  if (has("name")) body.name = form.name.trim();
  for (const key of TEXT_FIELDS) if (has(key)) body[key] = form[key].trim() || null;
  if (has("registrationDate")) body.registrationDate = form.registrationDate || null;
  if (has("reorderLevel")) body.reorderLevel = readWhole(form.reorderLevel) ?? 0;
  // Sold by the bottle now: what one strip held no longer applies.
  const holds = holdsSeveral(form.unit) ? readWhole(form.unitHolds) : has("unit") ? null : readWhole(saved.unitHolds);
  if (holds !== readWhole(saved.unitHolds)) body.unitHolds = holds;
  if (has("unitsPerPack")) body.unitsPerPack = readWhole(form.unitsPerPack) ?? 1;
  if (has("imageUrl")) body.imageUrl = form.imageUrl;
  if (has("isControlled")) body.isControlled = form.isControlled;
  if (has("requiresPrescription") || has("isControlled")) {
    body.requiresPrescription = form.isControlled || form.requiresPrescription;
  }
  if (has("isActive")) body.isActive = form.isActive;
  if (has("categoryId")) {
    // The first is the category a product is filed under; any others it has stay.
    const others = (product.categories ?? []).slice(1).map((c) => c.id).filter((id) => id !== form.categoryId);
    body.categoryIds = form.categoryId ? [form.categoryId, ...others] : others;
  }
  if (has("tagIds")) body.tagIds = form.tagIds;
  if (form.removedBarcodes.length || form.addedBarcodes.length) {
    body.barcodeChanges = {
      remove: form.removedBarcodes,
      add: form.addedBarcodes.map((row) => ({
        code: row.code, quantity: row.quantity, ...(row.label ? { label: row.label } : {}),
        ...(row.moveHere ? { moveHere: true } : {}),
      })),
    };
  }
  let prices: PriceChanges | null = null;
  if (has("price") || has("branchPrices") || has("maximum")) {
    prices = { applyTo: form.applyTo };
    if (has("price")) prices.sellingPrice = readPrice(form.price) ?? undefined;
    if (has("maximum")) prices.maxRetailPrice = readPrice(form.maximum);
    const branchPrices = Object.entries(form.branchPrices)
      .filter(([id, text]) => !sameNumber(text, saved.branchPrices[id] ?? ""))
      .map(([branchId, text]) => ({ branchId, sellingPrice: readPrice(text) }));
    if (branchPrices.length) prices.branchPrices = branchPrices;
  }
  return { body, prices };
}

/** The codes as they will be once saved. */
export function stagedBarcodes(product: Product, form: EditForm): Array<ProductBarcode | (StagedBarcode & { id: null })> {
  return [
    ...(product.barcodes ?? []).filter((row) => !form.removedBarcodes.includes(row.id)),
    ...form.addedBarcodes.map((row) => ({ ...row, id: null as null })),
  ];
}
