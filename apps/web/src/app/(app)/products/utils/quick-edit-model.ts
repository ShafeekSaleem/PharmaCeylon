import { DISPLAY_LOCALE } from "@pharmaceylon/shared";
import type { QuickEditChange, QuickEditRow } from "../types";
import { readPrice, readWhole } from "./product-words";

/** What was typed over one row. A box nobody touched isn't here. */
export type RowDraft = {
  row: QuickEditRow;
  price?: string;
  reorder?: string;
  barcode?: string;
  /** Why the server refused it, until the row is typed in again. */
  refused?: { field: Field; message: string; code?: string | null };
};
export type Field = "price" | "reorder" | "barcode";
export type Drafts = ReadonlyMap<string, RowDraft>;

const figure = (value: string | number) =>
  Number(value).toLocaleString(DISPLAY_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function savedText(row: QuickEditRow, field: Field): string {
  if (field === "price") return row.sellingPrice ? figure(row.sellingPrice) : "";
  if (field === "reorder") return String(row.reorderLevel);
  return row.barcode ?? "";
}

/** Whether what is typed means something other than what is saved: "480" is still 480.00. */
export function isChanged(draft: RowDraft, field: Field): boolean {
  const text = draft[field];
  if (text === undefined) return false;
  const { row } = draft;
  if (field === "price") return !Object.is(readPrice(text), row.sellingPrice ? Number(row.sellingPrice) : null);
  if (field === "reorder") return !Object.is(readWhole(text), row.reorderLevel);
  return text.replace(/\s/g, "") !== (row.barcode ?? "");
}

const FIELDS: Field[] = ["price", "reorder", "barcode"];
export const rowChanged = (draft: RowDraft) => FIELDS.some((field) => isChanged(draft, field));

export function typeInto(drafts: Drafts, row: QuickEditRow, field: Field, text: string): Drafts {
  const next = new Map(drafts);
  const draft: RowDraft = { ...(next.get(row.id) ?? { row }), [field]: text };
  delete draft.refused;
  next.set(row.id, draft);
  return next;
}

/**
 * The row as it is now, under what is typed. The price it is compared with stays the one that was
 * on the screen when it was typed over, so a price someone else set meanwhile is never undone
 * unseen. Once the server has said the price moved, or it is already the typed one, it is brought up to date.
 */
export function bringUpToDate(draft: RowDraft, row: QuickEditRow): RowDraft {
  const keepsPrice =
    isChanged(draft, "price") && draft.refused?.code !== "PRICE_MOVED" && isChanged({ ...draft, row }, "price");
  return { ...draft, row: keepsPrice ? { ...row, sellingPrice: draft.row.sellingPrice } : row };
}

/** Codes typed on two rows: only one of them can have it. */
function repeated(drafts: Drafts): ReadonlySet<string> {
  const seen = new Map<string, number>();
  for (const draft of drafts.values()) {
    const code = isChanged(draft, "barcode") ? draft.barcode!.replace(/\s/g, "") : "";
    if (code) seen.set(code, (seen.get(code) ?? 0) + 1);
  }
  return new Set([...seen].filter(([, times]) => times > 1).map(([code]) => code));
}

export type Problems = Partial<Record<Field, string>>;

export function rowProblems(draft: RowDraft, twice: ReadonlySet<string>): Problems {
  const problems: Problems = {};
  if (isChanged(draft, "price")) {
    const price = readPrice(draft.price!);
    const maximum = draft.row.maxRetailPrice ? Number(draft.row.maxRetailPrice) : null;
    if (price === null) problems.price = "Needs a price";
    else if (Number.isNaN(price) || price <= 0) problems.price = "Not a price";
    else if (maximum !== null && price > maximum) problems.price = `Over the maximum, ${figure(maximum)}`;
  }
  if (isChanged(draft, "reorder")) {
    const level = readWhole(draft.reorder!);
    if (level === null || Number.isNaN(level)) problems.reorder = "Needs a whole number";
  }
  if (isChanged(draft, "barcode") && twice.has(draft.barcode!.replace(/\s/g, ""))) problems.barcode = "Typed on two products";
  if (draft.refused) problems[draft.refused.field] = draft.refused.message;
  return problems;
}

/** What the bar under the grid counts, and what Save sends. */
export function review(drafts: Drafts) {
  const twice = repeated(drafts);
  const changed = [...drafts.values()].filter(rowChanged);
  const ready = changed.filter((draft) => Object.keys(rowProblems(draft, twice)).length === 0);
  return { twice, changed, ready, toFix: changed.length - ready.length };
}

export function changeOf(draft: RowDraft): QuickEditChange {
  const { row } = draft;
  return {
    productId: row.id,
    ...(isChanged(draft, "price")
      ? { sellingPrice: readPrice(draft.price!)!, priceWas: row.sellingPrice ? Number(row.sellingPrice) : null }
      : {}),
    ...(isChanged(draft, "reorder") ? { reorderLevel: readWhole(draft.reorder!)! } : {}),
    ...(isChanged(draft, "barcode") ? { barcode: draft.barcode!.replace(/\s/g, "") } : {}),
  };
}

/** Which box a refusal is about, so the message lands beside it. */
export function refusalField(code: string | null, change: QuickEditChange): Field {
  if (code === "BARCODE_TAKEN") return "barcode";
  if (code === "PRICE_OVER_MAXIMUM" || code === "PRICE_MOVED") return "price";
  return change.sellingPrice !== undefined ? "price" : change.reorderLevel !== undefined ? "reorder" : "barcode";
}

/* ── Change prices by % ── */

export const ROUNDING = [
  { value: "0", label: "Don't round" },
  { value: "1", label: "To the nearest rupee" },
  { value: "5", label: "To the nearest 5 rupees" },
  { value: "10", label: "To the nearest 10 rupees" },
];

/** A price after the change. Rounding never takes it to nothing, or back past where it started. */
export function percentPrice(price: number, percent: number, step: number): number {
  const exact = Math.round(price * (100 + percent)) / 100;
  if (step <= 0) return Math.max(exact, 0.01);
  const rounded = Math.round(exact / step) * step;
  const wrongWay = percent > 0 ? rounded < price : percent < 0 ? rounded > price : false;
  return rounded <= 0 || wrongWay ? Math.max(exact, 0.01) : rounded;
}
