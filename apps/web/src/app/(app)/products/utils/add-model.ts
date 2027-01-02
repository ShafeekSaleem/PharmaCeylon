import type { Product } from "../types";
import { expiryFromMonth, holdsSeveral, isPastMonth, readPrice, readWhole } from "./product-words";

export type AddKind = "item" | "medicine" | "register";

export type AddForm = {
  name: string;
  brandName: string;
  manufacturer: string;
  genericName: string;
  strength: string;
  dosageForm: string;
  schedule: string;
  registrationNo: string;
  requiresPrescription: boolean;
  isControlled: boolean;
  barcode: string;
  categoryId: string;
  price: string;
  cost: string;
  maximum: string;
  unit: string;
  unitHolds: string;
  unitsPerPack: string;
  packLabel: string;
  reorderLevel: string;
  qty: string;
  expiry: string;
  sku: string;
  storage: string;
  tagIds: string[];
  imageUrl: string | null;
};

/** "EMPAGLIFLOZIN TABLETS 10MG" is sold in strips, a syrup in bottles. */
function usualUnit(dosageForm: string | null | undefined): string {
  const form = dosageForm?.toLocaleLowerCase() ?? "";
  if (/tablet|capsule|lozenge/.test(form)) return "Strip";
  if (/syrup|suspension|solution|drops|liquid|lotion/.test(form)) return "Bottle";
  if (/cream|ointment|gel/.test(form)) return "Tube";
  if (/inhal/.test(form)) return "Inhaler";
  if (/inject|infusion/.test(form)) return "Vial";
  if (/sachet|powder/.test(form)) return "Sachet";
  return "";
}

/** "2X12'S" and "10 X 10's" end in how many one strip holds. */
function holdsFromPack(packSize: string | null | undefined): string {
  const match = /\d+\s*[x×]\s*(\d+)/i.exec(packSize ?? "");
  const n = match ? Number(match[1]) : 0;
  return n >= 2 && n <= 100 ? String(n) : "";
}

export function addForm(kind: AddKind, seed: { name?: string; barcode?: string; reference?: Product } = {}): AddForm {
  const ref = seed.reference;
  const unit = ref?.unit || usualUnit(ref?.dosageForm) || (kind === "item" ? "Pack" : "Strip");
  return {
    name: ref?.name ?? seed.name ?? "",
    brandName: ref?.brandName ?? "",
    manufacturer: ref?.manufacturer ?? "",
    genericName: ref?.genericName ?? "",
    strength: ref?.strength ?? "",
    dosageForm: ref?.dosageForm ?? "",
    schedule: ref?.schedule ?? "",
    registrationNo: ref?.registrationNo ?? "",
    requiresPrescription: ref?.requiresPrescription ?? false,
    isControlled: ref?.isControlled ?? false,
    barcode: seed.barcode ?? "",
    categoryId: "",
    price: "",
    cost: "",
    maximum: ref?.maxRetailPrice ? Number(ref.maxRetailPrice).toFixed(2) : "",
    unit,
    unitHolds: ref?.unitHolds ? String(ref.unitHolds) : ref && /^strip$/i.test(unit) ? holdsFromPack(ref.packSize) : "",
    unitsPerPack: "1",
    packLabel: "",
    reorderLevel: "",
    qty: "",
    expiry: "",
    sku: "",
    storage: ref?.storage ?? "",
    tagIds: [],
    imageUrl: ref?.imageUrl ?? null,
  };
}

export type AddErrors = Partial<Record<keyof AddForm, string>>;

export function addErrors(kind: AddKind, form: AddForm, canPrice: boolean): AddErrors {
  const errors: AddErrors = {};
  if (!form.name.trim()) errors.name = "Give the product a name";
  if (!form.categoryId) errors.categoryId = "Pick a category";
  const maximum = readPrice(form.maximum);
  if (maximum !== null && !(maximum > 0)) errors.maximum = "Enter a price like 520 or 520.50";
  const price = readPrice(form.price);
  if (canPrice) {
    if (price === null) errors.price = "Enter what it sells for";
    else if (!(price > 0)) errors.price = "Enter a price like 120 or 120.50";
    else if (maximum !== null && maximum > 0 && price > maximum) errors.price = `Over the maximum, LKR ${maximum.toFixed(2)}`;
  }
  const cost = readPrice(form.cost);
  if (cost !== null && Number.isNaN(cost)) errors.cost = "Enter a price like 90 or 90.50";
  if (holdsSeveral(form.unit) && Number.isNaN(readWhole(form.unitHolds))) errors.unitHolds = "Enter a whole number";
  if (Number.isNaN(readWhole(form.reorderLevel))) errors.reorderLevel = "Enter a whole number";
  const pack = readWhole(form.unitsPerPack);
  if (pack === null || !(pack > 0)) errors.unitsPerPack = "Enter a whole number, 1 or more";
  const qty = readWhole(form.qty);
  if (Number.isNaN(qty)) errors.qty = "Enter a whole number";
  if (qty !== null && qty > 0) {
    // Stock is held in batches, and a batch has an expiry date and a cost.
    if (!form.expiry.trim()) errors.expiry = "Needed to count stock";
    else if (!expiryFromMonth(form.expiry)) errors.expiry = "Month and year, like 03 / 2028";
    else if (isPastMonth(form.expiry)) errors.expiry = "Already expired";
    if (cost === null) errors.cost = "Needed to count stock";
    if (price === null) errors.price = "Needed to count stock";
  } else if (form.expiry.trim() && !expiryFromMonth(form.expiry)) errors.expiry = "Month and year, like 03 / 2028";
  if (kind === "medicine" && !form.genericName.trim()) errors.genericName = "Enter the generic name";
  return errors;
}

/** What is sent to add it. A register row supplies its own name, maker and registration. */
export function addBody(kind: AddKind, form: AddForm, canPrice: boolean): Record<string, unknown> {
  const text = (value: string) => value.trim() || undefined;
  const pack = readWhole(form.unitsPerPack) ?? 1;
  const shared: Record<string, unknown> = {
    barcode: text(form.barcode),
    categoryIds: [form.categoryId],
    ...(form.tagIds.length ? { tagIds: form.tagIds } : {}),
    unit: text(form.unit),
    // A number typed before "sold by" became a bottle isn't asked for any more.
    unitHolds: holdsSeveral(form.unit) ? (readWhole(form.unitHolds) ?? undefined) : undefined,
    unitsPerPack: pack,
    packLabel: pack > 1 ? text(form.packLabel) : undefined,
    reorderLevel: readWhole(form.reorderLevel) ?? undefined,
    storage: text(form.storage),
    imageUrl: form.imageUrl ?? undefined,
    ...(canPrice
      ? { sellingPrice: readPrice(form.price) ?? undefined, maxRetailPrice: readPrice(form.maximum) ?? undefined }
      : {}),
  };
  if (kind === "register") return shared;
  return {
    ...shared,
    name: form.name.trim(),
    sku: text(form.sku),
    brandName: text(form.brandName),
    manufacturer: text(form.manufacturer),
    ...(kind === "medicine"
      ? {
          genericName: text(form.genericName),
          strength: text(form.strength),
          dosageForm: text(form.dosageForm),
          schedule: text(form.schedule),
          registrationNo: text(form.registrationNo),
          requiresPrescription: form.requiresPrescription || form.isControlled,
          isControlled: form.isControlled,
        }
      : {}),
  };
}

/** Whether anything typed would be lost by closing. What was filled in for the person isn't. */
export function addTouched(form: AddForm, start: AddForm): boolean {
  const plain = (f: AddForm) => JSON.stringify({ ...f, categoryId: "" });
  return plain(form) !== plain(start);
}
