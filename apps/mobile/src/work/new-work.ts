import type { Feather } from "@expo/vector-icons";
import type { ComponentProps } from "react";
import {
  type FillCandidate,
  formatDayMonth,
  type PoPurpose,
  spareQty,
  STOCK_REQUEST_MAX_QTY,
  type StocktakeChoice,
  stockLineText,
  type StockRequestView,
  type TransferReason,
} from "@pharmaceylon/shared";
import type { StockListRow } from "../api/stock";
import type { ReorderItem } from "../api/work-create";
import { localDateWords } from "../i18n/dates";
import { type Phrase, t } from "../i18n/words";
import { suggestedAskQty } from "../stock/ask";
import { workWords as words } from "./work.words";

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
    get label() {
      return t(words.menuPo);
    },
    get detail() {
      return t(words.menuPoDetail);
    },
    icon: "shopping-cart",
    // Raising an order sets what the pharmacy pays, so the API also asks for costs.view.
    needs: ["purchasing.manage", "costs.view"],
  },
  {
    kind: "send",
    get label() {
      return t(words.menuSend);
    },
    get detail() {
      return t(words.menuSendDetail);
    },
    icon: "truck",
    needs: ["transfers.manage"],
  },
  {
    kind: "ask",
    get label() {
      return t(words.menuAsk);
    },
    get detail() {
      return t(words.menuAskDetail);
    },
    icon: "inbox",
    needs: ["transfers.manage"],
  },
  {
    kind: "stocktake",
    get label() {
      return t(words.menuStocktake);
    },
    get detail() {
      return t(words.menuStocktakeDetail);
    },
    icon: "clipboard",
    needs: ["stocktakes.use"],
  },
  {
    // Phase 4: a free task, for yourself or (managers) someone at the branch, once or on repeat.
    kind: "todo",
    get label() {
      return t(words.menuTodo);
    },
    get detail() {
      return t(words.menuTodoDetail);
    },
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
  get po() {
    return t(words.titlePo);
  },
  get send() {
    return t(words.titleSend);
  },
  get ask() {
    return t(words.titleAsk);
  },
  get stocktake() {
    return t(words.titleStocktake);
  },
  get todo() {
    return t(words.titleTodo);
  },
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
        hint: t(words.theyHave, {
          stock: stockLineText(row.availableQty, row.product.reorderLevel),
          count: there,
        }),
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
    const left =
      row.availableQty <= 0
        ? t(words.noneLeftLower)
        : t(words.countLeft, { count: row.availableQty });
    return [
      {
        productId: row.productId,
        name: row.product.name,
        // Lowest stock there first.
        available: row.availableQty,
        reorderLevel: row.product.reorderLevel,
        qty,
        hint: t(words.sendHint, { there: thereName, left, here: hereName, count: here }),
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
  return t(words.removed, { name: removed.line.name });
}

/** What the screen says once the work exists. */
export function poCreatedText(poNumber: string, status: string): string {
  return status === "pending_approval"
    ? t(words.poWaiting, { number: poNumber })
    : t(words.poDraft, { number: poNumber });
}

export function askResultText(
  branchName: string,
  sent: number,
  failed: readonly { name: string; message: string }[],
): string {
  const asked = sent > 0 ? t(words.askedFor, { branch: branchName, count: sent }) : "";
  if (failed.length === 0) return asked;
  const first = failed[0]!;
  // The message is the API's own words.
  const went =
    failed.length > 1
      ? t(words.askMoreFailed, {
          name: first.name,
          count: failed.length - 1,
          message: first.message,
        })
      : t(words.askOneFailed, { name: first.name, message: first.message });
  return [asked, went].filter(Boolean).join(" ");
}

/** "Panadol 500 mg: only 4 to send here." when the batches can't cover a line. */
export function shortBatchText(name: string, available: number): string {
  return available > 0
    ? t(words.shortBatch, { name, count: available })
    : t(words.noBatch, { name });
}

/**
 * Phase 3b, "Send" on another branch's request: the one line it asked for ("Kandy asked for 20 ·
 * needed by 19 Dec"). The amount can still be changed before sending.
 */
export function requestLine(request: StockRequestView): FormLine {
  const hint = request.neededBy
    ? t(words.requestHintBy, {
        branch: request.toBranch.name,
        count: request.qty,
        date: localDateWords(
          formatDayMonth(`${request.neededBy}T00:00:00Z`, { timeZone: "UTC" }),
        ),
      })
    : t(words.requestHint, { branch: request.toBranch.name, count: request.qty });
  return {
    productId: request.product.id,
    name: request.product.name,
    available: 0,
    reorderLevel: 0,
    qty: Math.max(1, Math.min(LINE_MAX_QTY, request.qty)),
    hint,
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
    hint: t(words.expiringHint),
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
  {
    value: "once",
    get label() {
      return t(words.repeatOnce);
    },
  },
  {
    value: "weekly",
    get label() {
      return t(words.repeatWeekly);
    },
  },
  {
    value: "monthly",
    get label() {
      return t(words.repeatMonthly);
    },
  },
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
  if (!title.trim()) return t(words.sayWhatNeedsDoing);
  if (repeat === "weekly" && weekdays.length === 0) return t(words.pickDays);
  if (repeat === "monthly" && !monthDay) return t(words.pickMonthDay);
  return null;
}

/** The note after a to-do or routine is added. `firstRun` is a routine's first date. */
export function todoAddedText(firstRun: string | null, today: string): string {
  if (!firstRun) return t(words.todoAdded);
  if (firstRun <= today) return t(words.todoAddedToday);
  return t(words.todoAddedOn, {
    date: localDateWords(formatDayMonth(`${firstRun}T00:00:00Z`, { timeZone: "UTC" })),
  });
}

/**
 * The forms' chips in the phone's words. The values (and the English saved with the work, such
 * as a transfer's "Reason: Low stock there.") come from `@pharmaceylon/shared`; only what the
 * chip shows is translated here.
 */
const PO_PURPOSE_WORDS: Readonly<Record<PoPurpose, Phrase>> = {
  restock_low_stock: words.purposeRestock,
  customer_order: words.purposeCustomer,
  replace_expired_damaged: words.purposeReplace,
  new_product: words.purposeNewProduct,
  seasonal_demand: words.purposeSeasonal,
  other: words.purposeOther,
};

export function poPurposeLabel(purpose: PoPurpose): string {
  return t(PO_PURPOSE_WORDS[purpose]);
}

const TRANSFER_REASON_WORDS: Readonly<Record<TransferReason, Phrase>> = {
  low_there: words.reasonLowThere,
  expiring_here: words.reasonExpiringHere,
  customer_waiting: words.reasonCustomerWaiting,
  other: words.reasonOther,
};

export function transferReasonLabel(reason: TransferReason): string {
  return t(TRANSFER_REASON_WORDS[reason]);
}

const STOCKTAKE_CHOICE_WORDS: Readonly<Record<StocktakeChoice, Phrase>> = {
  full: words.countWhole,
  area: words.countArea,
  near_expiry: words.countExpiring,
  zero_stock: words.countZero,
  products: words.countProducts,
};

export function stocktakeChoiceLabel(choice: StocktakeChoice): string {
  return t(STOCKTAKE_CHOICE_WORDS[choice]);
}

/** Monday first, as `WORK_WEEKDAY_SHORT` and the routines' day numbers (1 is Monday). */
const WEEKDAY_WORDS: readonly Phrase[] = [
  words.weekdayMon,
  words.weekdayTue,
  words.weekdayWed,
  words.weekdayThu,
  words.weekdayFri,
  words.weekdaySat,
  words.weekdaySun,
];

/** The short name of a routine's day, `day` 1 (Monday) to 7 (Sunday). */
export function weekdayLabel(day: number, fallback: string): string {
  const phrase = WEEKDAY_WORDS[day - 1];
  return phrase ? t(phrase) : fallback;
}

const DATE_CHIP_WORDS: Readonly<Record<string, Phrase>> = {
  Today: words.today,
  Tomorrow: words.tomorrow,
  "Today 5 PM": words.today5pm,
  "Tomorrow 5 PM": words.tomorrow5pm,
};

/**
 * A date chip from `@pharmaceylon/shared`'s choices ("Today", "Tomorrow", "Tomorrow 5 PM",
 * "Mon 22 Dec") in the phone's words; the day and month names go through `localDateWords`.
 */
export function dateChipLabel(label: string): string {
  const phrase = DATE_CHIP_WORDS[label];
  return phrase ? t(phrase) : localDateWords(label);
}
