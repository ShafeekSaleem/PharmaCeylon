import type { Feather } from "@expo/vector-icons";
import type { ComponentProps } from "react";
import {
  type FillCandidate,
  formatDayMonth,
  spareQty,
  STOCK_REQUEST_MAX_QTY,
  stockLineText,
  type StockRequestView,
} from "@pharmaceylon/shared";
import type { StockListRow } from "../api/stock";
import type { ReorderItem } from "../api/work-create";
import { suggestedAskQty } from "../stock/ask";

/**
 * Phone Work phase 3, "+ New" (Daily work plan, 17 Dec 2026): the menu, and the line list every
 * form shares. A form starts filled from stock levels; each line can be changed, removed (with
 * Undo) or added by name or barcode.
 */

export type NewKind = "po" | "send" | "ask" | "stocktake" | "todo";

type IconName = ComponentProps<typeof Feather>["name"];

export type NewMenuEntry = {
  kind: NewKind;
  label: string;
  detail: string;
  icon: IconName;
  /** Every one of these is needed at the branch. */
  needs: readonly string[];
};

export const NEW_MENU: readonly NewMenuEntry[] = [
  {
    kind: "po",
    label: "Purchase order",
    detail: "Filled from what is low at this supplier",
    icon: "shopping-cart",
    // Raising an order sets what the pharmacy pays, so the API also asks for costs.view.
    needs: ["purchasing.manage", "costs.view"],
  },
  {
    kind: "send",
    label: "Send stock to a branch",
    detail: "Filled from what they are short of",
    icon: "truck",
    needs: ["transfers.manage"],
  },
  {
    kind: "ask",
    label: "Ask another branch for stock",
    detail: "Filled from what is low here",
    icon: "inbox",
    needs: ["transfers.manage"],
  },
  {
    kind: "stocktake",
    label: "Stocktake",
    detail: "Counted on the desktop",
    icon: "clipboard",
    needs: ["stocktakes.use"],
  },
  {
    // Phase 4: a free task, for yourself or (managers) someone at the branch, once or on repeat.
    kind: "todo",
    label: "To-do",
    detail: "Once, or every week or month",
    icon: "check-square",
    needs: ["products.view"],
  },
];

/** The menu entries the person may use at the branch, from `/tenant/my-permissions`. */
export function newMenuFor(keys: readonly string[]): NewMenuEntry[] {
  const held = new Set(keys);
  return NEW_MENU.filter((entry) => entry.needs.every((key) => held.has(key)));
}

export function isNewKind(value: string): value is NewKind {
  return NEW_MENU.some((entry) => entry.kind === value);
}

export const NEW_TITLES: Readonly<Record<NewKind, string>> = {
  po: "New purchase order",
  send: "Send stock",
  ask: "Ask for stock",
  stocktake: "New stocktake",
  todo: "New to-do",
};

/** A line on a form. `hint` is the stock line under the name ("3 left · reorder at 20"). */
export type FormLine = FillCandidate & { hint: string };

/** The largest amount a line takes: a typo guard, the same as a stock request's. */
export const LINE_MAX_QTY = STOCK_REQUEST_MAX_QTY;

/** A purchase order line from the reorder list: its suggested amount, in units. */
export function poCandidates(items: readonly ReorderItem[]): FormLine[] {
  return items.map((item) => ({
    productId: item.productId,
    name: item.name,
    available: item.available,
    reorderLevel: item.reorderLevel,
    qty: Math.max(1, item.suggestedQty),
    hint: stockLineText(item.available, item.reorderLevel),
  }));
}

function availableAt(row: StockListRow, branchId: string): number {
  return row.otherBranches.find((branch) => branch.branchId === branchId)?.available ?? 0;
}

/**
 * Asking `fromBranchId`: this branch's own short products that the other branch has to sell,
 * each for the gap to the reorder level (never more than they have).
 */
export function askCandidates(rows: readonly StockListRow[], fromBranchId: string): FormLine[] {
  return rows.flatMap((row) => {
    const there = availableAt(row, fromBranchId);
    if (there <= 0) return [];
    return [
      {
        productId: row.productId,
        name: row.product.name,
        available: row.availableQty,
        reorderLevel: row.product.reorderLevel,
        qty: suggestedAskQty(row.reorderGap, there),
        hint: `${stockLineText(row.availableQty, row.product.reorderLevel)} · they have ${there}`,
      },
    ];
  });
}

/**
 * Sending to another branch: what that branch is short of (`rows` are read at that branch) and
 * this branch can spare above its own reorder level ("Kandy: 0 left · Matale has 24").
 */
export function sendCandidates(
  rows: readonly StockListRow[],
  hereBranchId: string,
  hereName: string,
  thereName: string,
): FormLine[] {
  return rows.flatMap((row) => {
    const here = availableAt(row, hereBranchId);
    const qty = spareQty(here, row.product.reorderLevel, row.reorderGap);
    if (qty < 1) return [];
    const left = row.availableQty <= 0 ? "none left" : `${row.availableQty} left`;
    return [
      {
        productId: row.productId,
        name: row.product.name,
        // Lowest stock there first.
        available: row.availableQty,
        reorderLevel: row.product.reorderLevel,
        qty,
        hint: `${thereName}: ${left} · ${hereName} has ${here}`,
      },
    ];
  });
}

/** A product picked from search, as a line. */
export function lineFromSearch(row: StockListRow, qty: number = 1): FormLine {
  return {
    productId: row.productId,
    name: row.product.name,
    available: row.availableQty,
    reorderLevel: row.product.reorderLevel,
    qty: Math.max(1, Math.min(LINE_MAX_QTY, qty)),
    hint: stockLineText(row.availableQty, row.product.reorderLevel),
  };
}

/** A line taken off the form, kept for Undo. */
export type RemovedLine = { line: FormLine; index: number };

export function setLineQty(lines: readonly FormLine[], productId: string, qty: number): FormLine[] {
  const clean = Math.max(1, Math.min(LINE_MAX_QTY, Math.round(qty) || 1));
  return lines.map((line) => (line.productId === productId ? { ...line, qty: clean } : line));
}

export function removeLine(
  lines: readonly FormLine[],
  productId: string,
): { lines: FormLine[]; removed: RemovedLine | null } {
  const index = lines.findIndex((line) => line.productId === productId);
  if (index < 0) return { lines: [...lines], removed: null };
  return {
    lines: lines.filter((line) => line.productId !== productId),
    removed: { line: lines[index]!, index },
  };
}

/** Undo puts the line back where it was (or last, if the list got shorter). */
export function restoreLine(lines: readonly FormLine[], removed: RemovedLine): FormLine[] {
  if (lines.some((line) => line.productId === removed.line.productId)) return [...lines];
  const next = [...lines];
  next.splice(Math.min(removed.index, next.length), 0, removed.line);
  return next;
}

/** Adds lines at the end, skipping products already on the form. */
export function addLines(lines: readonly FormLine[], more: readonly FormLine[]): FormLine[] {
  const seen = new Set(lines.map((line) => line.productId));
  return [...lines, ...more.filter((line) => !seen.has(line.productId))];
}

/** "Removed Panadol 500 mg" for the Undo bar. */
export function removedText(removed: RemovedLine): string {
  return `Removed ${removed.line.name}`;
}

/** What the screen says once the work exists. */
export function poCreatedText(poNumber: string, status: string): string {
  return status === "pending_approval"
    ? `${poNumber} is waiting for approval.`
    : `${poNumber} is saved as a draft.`;
}

export function askResultText(
  branchName: string,
  sent: number,
  failed: readonly { name: string; message: string }[],
): string {
  const asked =
    sent > 0 ? `Asked ${branchName} for ${sent} ${sent === 1 ? "product" : "products"}.` : "";
  if (failed.length === 0) return asked;
  const first = failed[0]!;
  const rest = failed.length > 1 ? ` and ${failed.length - 1} more` : "";
  return [asked, `${first.name}${rest} didn't go: ${first.message}`].filter(Boolean).join(" ");
}

/** "Panadol 500 mg: only 4 to send here." when the batches can't cover a line. */
export function shortBatchText(name: string, available: number): string {
  return available > 0 ? `${name}: only ${available} to send here.` : `${name}: none to send here.`;
}

/**
 * Phase 3b, "Send" on another branch's request: the one line it asked for ("Kandy asked for 20 ·
 * needed by 19 Dec"). The amount can still be changed before sending.
 */
export function requestLine(request: StockRequestView): FormLine {
  const needed = request.neededBy
    ? ` · needed by ${formatDayMonth(`${request.neededBy}T00:00:00Z`, { timeZone: "UTC" })}`
    : "";
  return {
    productId: request.product.id,
    name: request.product.name,
    available: 0,
    reorderLevel: 0,
    qty: Math.max(1, Math.min(LINE_MAX_QTY, request.qty)),
    hint: `${request.toBranch.name} asked for ${request.qty}${needed}`,
  };
}

/** Phase 3b, "Send to Kandy" from the expiry plan: the batch's product, for what may not sell. */
export function expiringLine(productId: string, name: string, qty: number): FormLine {
  return {
    productId,
    name,
    available: 0,
    reorderLevel: 0,
    qty: Math.max(1, Math.min(LINE_MAX_QTY, Math.floor(qty) || 1)),
    hint: "May not sell here before it expires",
  };
}

/**
 * Phase 4: may this person give a to-do to someone else, or set one to repeat, at the branch?
 * The same test as the API's: the management permission and an owner or manager role there.
 */
export function managesBranch(
  keys: readonly string[],
  branchRoles: readonly { branchId: string; role: string }[] | undefined,
  branchId: string,
): boolean {
  if (!keys.includes("tenant.management")) return false;
  return (branchRoles ?? []).some(
    (entry) => entry.branchId === branchId && (entry.role === "owner" || entry.role === "manager"),
  );
}

export type RepeatChoice = "once" | "weekly" | "monthly";

export const REPEAT_OPTIONS: readonly { value: RepeatChoice; label: string }[] = [
  { value: "once", label: "Doesn't repeat" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
];

/** Monthly routines run on day 1 to 28, so every month has the day. */
export const MONTH_DAY_OPTIONS: readonly { value: string; label: string }[] = Array.from(
  { length: 28 },
  (_, index) => ({ value: String(index + 1), label: String(index + 1) }),
);

/** What a new to-do form is missing, in the person's words; null when it can be added. */
export function todoProblem(
  title: string,
  repeat: RepeatChoice,
  weekdays: readonly number[],
  monthDay: string,
): string | null {
  if (!title.trim()) return "Say what needs doing.";
  if (repeat === "weekly" && weekdays.length === 0) return "Pick the days it repeats on.";
  if (repeat === "monthly" && !monthDay) return "Pick the day of the month.";
  return null;
}

/** The note after a to-do or routine is added. `firstRun` is a routine's first date. */
export function todoAddedText(firstRun: string | null, today: string): string {
  if (!firstRun) return "Added to Work.";
  if (firstRun <= today) return "Added to Work. The first one is today.";
  return `Added. The first one shows on ${formatDayMonth(`${firstRun}T00:00:00Z`, { timeZone: "UTC" })}.`;
}
