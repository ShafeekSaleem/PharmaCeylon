/**
 * Phone Work phase 3 (Daily work plan, 17 Dec 2026): "+ New" starts a purchase order, sends stock
 * to a branch, asks another branch for stock or starts a stocktake. Every form starts filled from
 * stock levels (up to five lines) and the person changes, removes or adds lines. These are the
 * pure rules both the API and the phone use, so their words and sums agree.
 */
import { dayKey, weekdayDayMonth } from "./daily-work-presentation";

/** What a purchase order is for (plan decision 3). Required on new orders from the phone. */
export const PO_PURPOSES = [
  "restock_low_stock",
  "customer_order",
  "replace_expired_damaged",
  "new_product",
  "seasonal_demand",
  "other",
] as const;
export type PoPurpose = (typeof PO_PURPOSES)[number];

export const PO_PURPOSE_LABELS: Readonly<Record<PoPurpose, string>> = {
  restock_low_stock: "Restock low stock",
  customer_order: "Customer order",
  replace_expired_damaged: "Replace expired or damaged stock",
  new_product: "New product",
  seasonal_demand: "Seasonal demand",
  other: "Other",
};

/** Length of the purpose note, matching the database column. */
export const PO_PURPOSE_NOTE_MAX = 200;

/** How many lines a new form fills by itself. */
export const NEW_WORK_FILL_MAX = 5;

/** The tax the API puts on a purchase order line when none is sent. */
export const PO_DEFAULT_TAX_PERCENT = 18;

export function isPoPurpose(value: unknown): value is PoPurpose {
  return typeof value === "string" && (PO_PURPOSES as readonly string[]).includes(value);
}

/** Why the purpose can't be sent yet, or null when it can. */
export function poPurposeProblem(
  purpose: PoPurpose | null | undefined,
  note: string | null | undefined,
): string | null {
  if (!purpose) return "Pick what the order is for.";
  const text = note?.trim() ?? "";
  if (purpose === "other" && !text) return "Say what the order is for.";
  if (text.length > PO_PURPOSE_NOTE_MAX) return "Keep the note to 200 characters.";
  return null;
}

/** The fact on a Work row: "For restock low stock", or the note for Other ("For: clinic order"). */
export function poPurposeFact(
  purpose: string | null | undefined,
  note: string | null | undefined,
): string | null {
  if (!isPoPurpose(purpose)) return null;
  const text = note?.trim();
  if (purpose === "other") return text ? `For: ${text}` : null;
  return `For ${PO_PURPOSE_LABELS[purpose].toLowerCase()}`;
}

/** A product a form may fill in: its stock here and how many to start with. */
export type FillCandidate = {
  productId: string;
  name: string;
  /** Units the branch can sell now. */
  available: number;
  reorderLevel: number;
  /** Units to start the line with; at least 1. */
  qty: number;
};

/**
 * The lines a form starts with, or the next ones for "Add more from low stock": lowest stock
 * first, skipping products already on the form and any the person removed.
 */
export function fillLines<T extends FillCandidate>(
  candidates: readonly T[],
  skip: ReadonlySet<string> = new Set(),
  max: number = NEW_WORK_FILL_MAX,
): T[] {
  const seen = new Set(skip);
  const picked: T[] = [];
  const ordered = [...candidates].sort(
    (a, b) => a.available - b.available || a.name.localeCompare(b.name),
  );
  for (const candidate of ordered) {
    if (picked.length >= max) break;
    if (seen.has(candidate.productId) || candidate.qty < 1) continue;
    seen.add(candidate.productId);
    picked.push(candidate);
  }
  return picked;
}

/** "3 left · reorder at 20", the line under a product on the form. */
export function stockLineText(available: number, reorderLevel: number): string {
  const left = available <= 0 ? "None left" : `${available} left`;
  return reorderLevel > 0 ? `${left} · reorder at ${reorderLevel}` : left;
}

/** One purchase order line as the phone holds it. `unitCost` is null with no supplier price. */
export type PoDraftLine = {
  productId: string;
  qty: number;
  unitCost: string | number | null;
  discountPercent?: number | null;
};

/**
 * The order's total as the API will count it: each line less its discount, plus the default tax
 * (the API's `linesValue` with no shipping). Lines with no price are left out and counted.
 */
export function poDraftTotal(lines: readonly PoDraftLine[]): { total: number; unpriced: number } {
  let cents = 0;
  let unpriced = 0;
  for (const line of lines) {
    if (line.unitCost === null || line.unitCost === "" || !Number.isFinite(Number(line.unitCost))) {
      unpriced += 1;
      continue;
    }
    const base = Number(line.unitCost) * line.qty;
    const net = base - (base * (line.discountPercent ?? 0)) / 100;
    cents += Math.round((net + (net * PO_DEFAULT_TAX_PERCENT) / 100) * 100);
  }
  return { total: cents / 100, unpriced };
}

/** A supplier the order form offers. */
export type SupplierPick = {
  id: string;
  name: string;
  leadTimeDays: number;
  /** When this branch last raised an order with them, or null. */
  lastOrderedAt: string | null;
};

/** The suppliers used most recently here come first (three at most), then everyone by name. */
export function orderSupplierPicks<T extends SupplierPick>(
  suppliers: readonly T[],
  recent = 3,
): T[] {
  const byName = [...suppliers].sort((a, b) => a.name.localeCompare(b.name));
  const top = byName
    .filter((s) => s.lastOrderedAt)
    .sort((a, b) => Date.parse(b.lastOrderedAt ?? "") - Date.parse(a.lastOrderedAt ?? ""))
    .slice(0, recent);
  const topIds = new Set(top.map((s) => s.id));
  return [...top, ...byName.filter((s) => !topIds.has(s.id))];
}

export type DateChoice = { date: string; label: string };

/**
 * The expected-date chips: the next week from tomorrow, and the supplier's usual day when it is
 * further out. `pick` is the usual day (today plus the lead time, at least tomorrow).
 */
export function expectedOnChoices(
  leadTimeDays: number,
  now: number = Date.now(),
  timeZone?: string,
): { choices: DateChoice[]; pick: string } {
  const [y, m, d] = dayKey(now, timeZone).split("-").map(Number) as [number, number, number];
  const at = (offset: number) => {
    const day = new Date(Date.UTC(y, m - 1, d + offset, 12));
    return {
      date: day.toISOString().slice(0, 10),
      label: offset === 1 ? "Tomorrow" : weekdayDayMonth(day.getTime(), "UTC"),
    };
  };
  const lead = Math.max(1, Math.round(Number.isFinite(leadTimeDays) ? leadTimeDays : 1));
  const choices: DateChoice[] = [];
  for (let offset = 1; offset <= 7; offset += 1) choices.push(at(offset));
  if (lead > 7) choices.push(at(lead));
  return { choices, pick: at(lead).date };
}

/** Why stock is sent (plan, Transfer and stock request). Saved at the start of the notes. */
export const TRANSFER_REASONS = [
  { value: "low_there", label: "Low stock there" },
  { value: "expiring_here", label: "Expiring here" },
  { value: "customer_waiting", label: "Customer waiting" },
  { value: "other", label: "Other" },
] as const;
export type TransferReason = (typeof TRANSFER_REASONS)[number]["value"];

/** The transfer's notes: "Reason: Low stock there. Deliver before 10 AM" (2000 at most). */
export function transferNotes(reason: TransferReason, note?: string | null): string {
  const label = TRANSFER_REASONS.find((r) => r.value === reason)?.label ?? "Other";
  const text = note?.trim();
  return (text ? `Reason: ${label}. ${text}` : `Reason: ${label}.`).slice(0, 2000);
}

/**
 * How many this branch can spare for another: what it has above its own reorder level, and never
 * more than the other branch is short of. 0 means don't offer it.
 */
export function spareQty(availableHere: number, reorderLevel: number, gapThere: number): number {
  const spare = Math.max(0, availableHere - Math.max(0, reorderLevel));
  return Math.max(0, Math.min(spare, Math.max(1, gapThere)));
}

export type BatchStock = {
  id: string;
  expiryDate: string;
  availableQty: number;
  expired?: boolean;
  isQuarantined?: boolean;
};

/**
 * The batches a transfer line takes, the soonest expiry first (FEFO), skipping expired or held
 * batches. Null when the branch can't cover `qty`.
 */
export function pickBatchesFefo(
  batches: readonly BatchStock[],
  qty: number,
): { batchId: string; qty: number }[] | null {
  let left = qty;
  const picked: { batchId: string; qty: number }[] = [];
  const usable = batches
    .filter((b) => !b.expired && !b.isQuarantined && b.availableQty > 0)
    .sort((a, b) => Date.parse(a.expiryDate) - Date.parse(b.expiryDate));
  for (const batch of usable) {
    if (left <= 0) break;
    const take = Math.min(left, batch.availableQty);
    picked.push({ batchId: batch.id, qty: take });
    left -= take;
  }
  return left > 0 ? null : picked;
}

/** What a stocktake counts, in the phone's words, and the API's scope for each. */
export const STOCKTAKE_CHOICES = [
  { value: "full", scope: "full", label: "Whole branch" },
  { value: "area", scope: "cycle", label: "A shelf area" },
  { value: "near_expiry", scope: "near_expiry", label: "Expiring soon" },
  { value: "zero_stock", scope: "zero_stock", label: "Shown as none left" },
  { value: "products", scope: "custom", label: "Some products" },
] as const;
export type StocktakeChoice = (typeof STOCKTAKE_CHOICES)[number]["value"];

/** Why the stocktake can't start yet, or null when it can. */
export function stocktakeProblem(
  choice: StocktakeChoice | null,
  area: string,
  productCount: number,
): string | null {
  if (!choice) return "Pick what to count.";
  if (choice === "area" && !area.trim()) return "Name the shelf area, such as Shelf B.";
  if (choice === "products" && productCount === 0) return "Add the products to count.";
  return null;
}

/** The stocktake's title: "Shelf B count", "Whole branch count". */
export function stocktakeTitle(choice: StocktakeChoice, area: string): string {
  if (choice === "area" && area.trim()) return `${area.trim()} count`.slice(0, 160);
  const label = STOCKTAKE_CHOICES.find((c) => c.value === choice)?.label ?? "Stock";
  return `${label} count`;
}

/** The date chips for "due", from today: "Today", "Tomorrow", then "Mon 22 Dec". */
export function dueDateChoices(now: number = Date.now(), timeZone?: string): DateChoice[] {
  const [y, m, d] = dayKey(now, timeZone).split("-").map(Number) as [number, number, number];
  const choices: DateChoice[] = [];
  for (let offset = 0; offset <= 6; offset += 1) {
    const day = new Date(Date.UTC(y, m - 1, d + offset, 12));
    choices.push({
      date: day.toISOString().slice(0, 10),
      label:
        offset === 0 ? "Today" : offset === 1 ? "Tomorrow" : weekdayDayMonth(day.getTime(), "UTC"),
    });
  }
  return choices;
}

/**
 * Phone Work phase 3b: one batch on the expiry plan (`GET /dashboard/work/expiry-plan`). `excess`
 * is what may not sell before its date at this branch's pace; `value` is that at cost, only for
 * someone with `costs.view`. `busierBranch` sold more of the product than here in 90 days.
 */
export type ExpiryPlanBatch = {
  batchId: string;
  productId: string;
  productName: string;
  batchNo: string;
  /** Date only (YYYY-MM-DD). */
  expiryDate: string;
  available: number;
  excess: number;
  soldLast90Days: number;
  value: number | null;
  supplier: { id: string; name: string } | null;
  busierBranch: { id: string; name: string; soldLast90Days: number } | null;
};

export type ExpiryPlanResponse = { asOf: string; timezone: string; batches: ExpiryPlanBatch[] };

/** "Sells about 4 a week here" from 90 days of sales, or that none sold. */
export function sellingPaceText(soldLast90Days: number): string {
  if (soldLast90Days <= 0) return "None sold here in 90 days";
  const perWeek = (soldLast90Days / 90) * 7;
  if (perWeek >= 1) return `Sells about ${Math.round(perWeek)} a week here`;
  const perMonth = (soldLast90Days / 90) * 30;
  return perMonth >= 1
    ? `Sells about ${Math.round(perMonth)} a month here`
    : "Sells less than 1 a month here";
}
