/** Label sizes, what a label says, and how many of each to print (PD1 #559). */
import type { LabelProduct } from "../types";
import { barcodeBars } from "./barcode-bars";

export type LabelSize = {
  id: string;
  label: string;
  /** Millimetres. */
  width: number;
  height: number;
  /** A sheet of stickers on A4, with the blank edges before the first one. */
  sheet?: { columns: number; rows: number; left: number; top: number; gapX: number; gapY: number };
};

export const ROLL_SIZES: LabelSize[] = [
  { id: "38x25", label: "38 × 25 mm, label roll", width: 38, height: 25 },
  { id: "50x25", label: "50 × 25 mm, label roll", width: 50, height: 25 },
  { id: "40x30", label: "40 × 30 mm, label roll", width: 40, height: 30 },
  { id: "50x30", label: "50 × 30 mm, label roll", width: 50, height: 30 },
  { id: "58x40", label: "58 × 40 mm, label roll", width: 58, height: 40 },
];

export const SHEET_SIZES: LabelSize[] = [
  {
    id: "a4-65", label: "65 on a sheet, 38 × 21 mm", width: 38.1, height: 21.2,
    sheet: { columns: 5, rows: 13, left: 4.7, top: 10.7, gapX: 2.5, gapY: 0 },
  },
  {
    id: "a4-40", label: "40 on a sheet, 52 × 29 mm", width: 52.5, height: 29.7,
    sheet: { columns: 4, rows: 10, left: 0, top: 0, gapX: 0, gapY: 0 },
  },
  {
    id: "a4-24", label: "24 on a sheet, 64 × 34 mm", width: 63.5, height: 33.9,
    sheet: { columns: 3, rows: 8, left: 7.2, top: 12.9, gapX: 2.5, gapY: 0 },
  },
];

export type PrintOn = "roll" | "sheet";
export const sizesFor = (on: PrintOn) => (on === "sheet" ? SHEET_SIZES : ROLL_SIZES);

export type LabelPart = "name" | "price" | "barcode" | "expiry" | "pharmacy";
export const LABEL_PARTS: Array<{ id: LabelPart; label: string }> = [
  { id: "name", label: "Name" },
  { id: "price", label: "Price" },
  { id: "barcode", label: "Barcode" },
  { id: "expiry", label: "Expiry" },
  { id: "pharmacy", label: "Pharmacy name" },
];

export type LabelSetup = { on: PrintOn; size: string; parts: LabelPart[] };
export const DEFAULT_SETUP: LabelSetup = { on: "roll", size: "38x25", parts: ["name", "price", "barcode"] };
const SETUP_KEY = "pc-product-labels-v1";

/** The printer doesn't change from one day to the next, so the last choice comes back. */
export function loadSetup(): LabelSetup {
  try {
    const saved = JSON.parse(window.localStorage.getItem(SETUP_KEY) ?? "null") as Partial<LabelSetup> | null;
    if (!saved || (saved.on !== "roll" && saved.on !== "sheet")) return DEFAULT_SETUP;
    const size = sizesFor(saved.on).find((s) => s.id === saved.size) ?? sizesFor(saved.on)[0]!;
    const parts = LABEL_PARTS.map((p) => p.id).filter((id) => saved.parts?.includes(id));
    return { on: saved.on, size: size.id, parts: parts.length ? parts : DEFAULT_SETUP.parts };
  } catch {
    return DEFAULT_SETUP;
  }
}

export function saveSetup(setup: LabelSetup) {
  try {
    window.localStorage.setItem(SETUP_KEY, JSON.stringify(setup));
  } catch {
    /* Private browsing: the choice just isn't remembered. */
  }
}

export const MAX_LABELS = 2000;
export const MAX_PER_PRODUCT = 999;

/** One for each pack on the shelf that has no barcode of its own; one shelf label otherwise. */
export function startingCount(product: LabelProduct): number {
  const marksEachPack = product.ownCode || !product.barcode;
  const held = product.qtyOnHand ?? 0;
  return marksEachPack && held > 0 ? Math.min(held, MAX_PER_PRODUCT) : 1;
}

/** A label printer draws eight dots to the millimetre; a bar that isn't whole dots scans badly. */
const DOT_MM = 0.125;
const QUIET_MODULES = 9;

/** The widest whole-dot bar that fits, or null when the code is too long for the label. */
export function moduleWidth(code: string, labelWidth: number): number | null {
  const bars = barcodeBars(code);
  if (!bars) return null;
  const dots = Math.floor(labelWidth / (bars.modules + QUIET_MODULES * 2) / DOT_MM);
  return dots >= 1 ? Math.min(dots, 4) * DOT_MM : null;
}
