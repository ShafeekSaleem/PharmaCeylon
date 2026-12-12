import {
  type DailyWorkAuditHistoryEntry,
  type DailyWorkItem,
  formatDayMonth,
  type WorkCategory,
} from "@pharmaceylon/shared";
import { durationText } from "../ui/format";

/**
 * How the Daily work tab writes a task (M2 #398 Phase 2): the web's category names, a due label
 * from the mockups, and history lines in plain words.
 */

const CATEGORY_LABELS: Record<WorkCategory, string> = {
  purchasing: "Purchasing",
  transfers: "Transfers",
  returns: "Supplier returns",
  stocktakes: "Stocktakes",
  counter: "Counter",
  inventory: "Stock safety",
  setup: "Getting started",
};

/** The web's names for task categories (`daily-work-derivations.ts`). */
export function categoryLabel(category: WorkCategory): string {
  return CATEGORY_LABELS[category] ?? "Other";
}

/** The chips across the top of the tab, in the mockups' order. */
export const WORK_CHIPS = [
  { filter: "all", label: "All" },
  { filter: "mine", label: "Mine" },
  { filter: "overdue", label: "Overdue" },
  { filter: "counter", label: "At the counter" },
] as const;

export type WorkChipFilter = (typeof WORK_CHIPS)[number]["filter"];

export type DueTone = "danger" | "warn" | "plain";
export type DueLabel = { tone: DueTone; text: string };

/** A task waiting this long with no deadline is drawn in amber. */
export const LONG_WAIT_MS = 4 * 60 * 60_000;

function dayKey(iso: string | number, timeZone: string): string {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone });
}

/**
 * "2 days late" in red; "Waiting 10 h" in amber once a task without a deadline has waited a
 * while; otherwise "Due today" or "Due 12 Dec". Days are the branch's own.
 */
export function dueLabel(
  item: Pick<DailyWorkItem, "dueAt" | "overdue" | "createdAt">,
  asOf: string,
  timeZone: string,
): DueLabel {
  const now = new Date(asOf).getTime();
  if (item.dueAt) {
    const due = new Date(item.dueAt).getTime();
    if (item.overdue || due < now) {
      return { tone: "danger", text: `${durationText(now - due)} late` };
    }
    if (dayKey(item.dueAt, timeZone) === dayKey(asOf, timeZone)) {
      return { tone: "plain", text: "Due today" };
    }
    return { tone: "plain", text: `Due ${formatDayMonth(item.dueAt, { timeZone })}` };
  }
  const waited = now - new Date(item.createdAt).getTime();
  return {
    tone: waited >= LONG_WAIT_MS ? "warn" : "plain",
    text: `Waiting ${durationText(waited)}`,
  };
}

export type WorkSection = { category: WorkCategory; title: string; items: DailyWorkItem[] };

/**
 * Tasks grouped by category, keeping the API's order (most urgent first) inside each group and
 * ordering groups by their most urgent task.
 */
export function groupByCategory(items: readonly DailyWorkItem[]): WorkSection[] {
  const sections = new Map<WorkCategory, WorkSection>();
  for (const item of items) {
    let section = sections.get(item.category);
    if (!section) {
      section = { category: item.category, title: categoryLabel(item.category), items: [] };
      sections.set(item.category, section);
    }
    section.items.push(item);
  }
  return [...sections.values()];
}

/** What the card's button does: counter steps are done there, not on the phone (D6). */
export type CardAction = "counter" | "assign" | "escalate" | null;

export function cardAction(
  item: Pick<DailyWorkItem, "where" | "canAssign" | "priorityOverride">,
): CardAction {
  if (item.where === "counter") return "counter";
  if (item.canAssign) return "assign";
  if (canEscalate(item)) return "escalate";
  return null;
}

/** Already-urgent tasks (escalated or set to urgent by a manager) can't be escalated again. */
export function canEscalate(item: Pick<DailyWorkItem, "where" | "priorityOverride">): boolean {
  return item.where !== "counter" && item.priorityOverride?.level !== 0;
}

const HISTORY_LABELS: Record<string, string> = {
  "daily_work.assigned": "Assigned",
  "daily_work.unassigned": "Unassigned",
  "daily_work.priority_set": "Priority changed",
  "daily_work.priority_reset": "Priority set back to automatic",
  "daily_work.escalated": "Escalated",
  "daily_work.snoozed": "Snoozed",
  "daily_work.unsnoozed": "Brought back from snooze",
};

/** "Escalated by Nimal Perera: Supplier is waiting". */
export function historyLine(entry: DailyWorkAuditHistoryEntry): string {
  const what = HISTORY_LABELS[entry.eventName] ?? "Changed";
  const who = entry.actorName ? ` by ${entry.actorName}` : "";
  const reason = typeof entry.payload?.reason === "string" ? entry.payload.reason.trim() : "";
  return reason ? `${what}${who}: ${reason}` : `${what}${who}`;
}

/** Explains why someone can't be picked in the Assign list. */
export function ineligibleReason(reason: string | null): string | null {
  switch (reason) {
    case "requester_cannot_approve":
      return "Asked for this, so can't approve it";
    case "missing_permission":
      return "Can't do this step";
    case "account_disabled":
      return "Account turned off";
    case "no_branch_role":
      return "Doesn't work at this branch";
    default:
      return null;
  }
}
