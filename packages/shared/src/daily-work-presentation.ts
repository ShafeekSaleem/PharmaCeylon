import { UNSNOOZABLE_DAILY_WORK_KINDS, type DailyWorkItem, type DailyWorkKind } from "./dashboard";
import { DISPLAY_LOCALE } from "./display-format";

/**
 * Phone Work list, phase 1 (plan 17 Dec 2026): one list with four sections, one button per row,
 * and a "why now" line under the facts. Pure, so the API, the phone and the tests agree.
 */
export type WorkSection = "decision" | "fix" | "yours" | "counter";
/** When the task wants doing: the Top 3 on Today and the summary count use `now` and `today`. */
export type WorkBucket = "now" | "today" | "week" | "waiting";
/** `late` is drawn red, `soon` amber, `calm` grey. */
export type WorkTone = "late" | "soon" | "calm";
/** The one button on a row. `none` rows have no button (counter steps, blocked decisions). */
export type WorkPrimaryAction = "review" | "assign" | "open" | "none";

export type WorkPresentation = {
  section: WorkSection;
  bucket: WorkBucket;
  why: string;
  tone: WorkTone;
  primaryAction: WorkPrimaryAction;
  /** At most three short facts, e.g. "Global Pharma", "14 items", "LKR 186,400.00". */
  facts: string[];
};

export const WORK_SECTION_ORDER: readonly WorkSection[] = ["decision", "fix", "yours", "counter"];

export const WORK_SECTION_TITLES: Readonly<Record<WorkSection, string>> = {
  decision: "Needs your decision",
  fix: "Fix first",
  yours: "Your work",
  counter: "At the counter",
};

/** Recovery work that has to be fixed before ordinary tasks: the unsnoozable kinds and mismatches. */
const FIX_KINDS: ReadonlySet<string> = new Set<string>([
  ...UNSNOOZABLE_DAILY_WORK_KINDS,
  "counter_mismatch.review",
]);

/** Kinds where a customer's or supplier's money is waiting on the branch. */
const MONEY_KINDS: ReadonlySet<string> = new Set<DailyWorkKind>([
  "sale_refund.approve",
  "sale_refund.execute",
  "supplier_cash_payout.approve",
  "supplier_cash_payout.execute",
  "payment_recovery.review",
  "collected_money.review",
]);

/** A decision that has waited this long is moved up to "today". */
const DECISION_WAIT_SOON_MS = 4 * 60 * 60 * 1000;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "35 min", "10 h", "2 days". */
export function workDurationText(ms: number): string {
  const age = Math.max(0, ms);
  if (age < HOUR) return `${Math.max(1, Math.floor(age / MINUTE))} min`;
  if (age < 2 * DAY) return `${Math.floor(age / HOUR)} h`;
  return `${Math.floor(age / DAY)} days`;
}

function dayKey(at: number, timeZone: string | undefined): string {
  return new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    ...(timeZone ? { timeZone } : {}),
  }).format(new Date(at));
}

/** "Fri 19 Dec". */
function weekdayDayMonth(at: number, timeZone: string | undefined): string {
  const parts: Partial<Record<string, string>> = {};
  const fmt = new Intl.DateTimeFormat(DISPLAY_LOCALE, {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(timeZone ? { timeZone } : {}),
  });
  for (const part of fmt.formatToParts(new Date(at))) parts[part.type] = part.value;
  return `${parts.weekday} ${parts.day} ${parts.month}`;
}

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}

function parseTime(value: string | null | undefined): number | null {
  if (!value) return null;
  const at = Date.parse(value);
  return Number.isNaN(at) ? null : at;
}

export function workSectionOf(
  item: Pick<DailyWorkItem, "where" | "approval" | "kind">,
): WorkSection {
  if (item.where === "counter") return "counter";
  if (item.approval) return "decision";
  if (FIX_KINDS.has(item.kind)) return "fix";
  return "yours";
}

/**
 * The facts under a row's title: the server's `facts` when it sent them, else the parts of
 * `detail` and the reference. The requester is added when it is someone else.
 */
export function workFactsOf(
  item: Pick<DailyWorkItem, "detail" | "reference" | "requester" | "mine"> & {
    facts?: string[];
  },
  viewerId?: string | null,
): string[] {
  const facts =
    item.facts && item.facts.length > 0
      ? [...item.facts]
      : [
          ...item.detail
            .split(" · ")
            .map((part) => part.trim())
            .filter(Boolean),
          ...(item.reference ? [item.reference] : []),
        ];
  if (item.requester && item.requester.id !== viewerId && facts.length < 3) {
    facts.push(`Asked by ${firstName(item.requester.name)}`);
  }
  return facts.slice(0, 3);
}

export function presentWorkItem(
  item: DailyWorkItem & { facts?: string[] },
  opts: { now?: number; timeZone?: string; viewerId?: string | null } = {},
): WorkPresentation {
  const now = opts.now ?? Date.now();
  const section = workSectionOf(item);
  const created = parseTime(item.createdAt) ?? now;
  const due = parseTime(item.dueAt);
  const waited = now - created;
  const dueToday =
    due !== null && !item.overdue && dayKey(due, opts.timeZone) === dayKey(now, opts.timeZone);
  const withSomeoneElse = item.assignee != null && !item.mine;
  const money = MONEY_KINDS.has(item.kind);

  let primaryAction: WorkPrimaryAction;
  if (section === "counter") primaryAction = "none";
  else if (item.approval) primaryAction = item.blocked ? "none" : "review";
  else if (item.assignee == null && item.canAssign && !item.mine) primaryAction = "assign";
  else primaryAction = "open";

  let why: string;
  let tone: WorkTone = "calm";
  if (item.blocked) {
    why = "Needs another approver";
  } else if (item.overdue && due !== null) {
    why = `${workDurationText(now - due)} late`;
    tone = "late";
  } else if (item.overdue) {
    why = "Late";
    tone = "late";
  } else if (item.approval) {
    why = `Waiting ${workDurationText(waited)}`;
    tone = waited >= DECISION_WAIT_SOON_MS ? "soon" : "calm";
  } else if (dueToday) {
    why = "Due today";
    tone = "soon";
  } else if (due !== null && due > now) {
    why = `Due ${weekdayDayMonth(due, opts.timeZone)}`;
  } else if (withSomeoneElse) {
    why = `With ${firstName(item.assignee!.name)}`;
  } else if (money) {
    why = "Money waiting";
    tone = "soon";
  } else if (item.assignee == null && item.canAssign && !item.mine) {
    why = "Nobody has it yet";
  } else {
    why = `Open ${workDurationText(waited)}`;
  }
  if (item.priority === 0 && tone === "calm" && !item.blocked) tone = "soon";

  let bucket: WorkBucket;
  if (item.overdue || (item.priority === 0 && !item.blocked) || (money && section === "fix"))
    bucket = "now";
  else if (item.blocked || (withSomeoneElse && section !== "decision")) bucket = "waiting";
  else if (
    dueToday ||
    (item.approval && waited >= DECISION_WAIT_SOON_MS) ||
    money ||
    section === "fix"
  )
    bucket = "today";
  else bucket = "week";
  if (bucket === "now" && tone === "calm") tone = "soon";

  return {
    section,
    bucket,
    why,
    tone,
    primaryAction,
    facts: workFactsOf(item, opts.viewerId),
  };
}

const BUCKET_RANK: Readonly<Record<WorkBucket, number>> = {
  now: 0,
  today: 1,
  week: 2,
  waiting: 3,
};
const SECTION_RANK: Readonly<Record<WorkSection, number>> = {
  fix: 0,
  decision: 1,
  yours: 2,
  counter: 3,
};

/**
 * Today's "Top 3 for you": the most pressing tasks the viewer can act on (not counter steps,
 * not blocked, not with someone else), in bucket order, then section, then the server's order.
 */
export function topWorkItems<T extends DailyWorkItem & { facts?: string[] }>(
  items: readonly T[],
  opts: {
    now?: number;
    timeZone?: string;
    viewerId?: string | null;
    limit?: number;
  } = {},
): { item: T; view: WorkPresentation }[] {
  const limit = opts.limit ?? 3;
  return items
    .map((item, index) => ({ item, index, view: presentWorkItem(item, opts) }))
    .filter(({ view }) => view.primaryAction !== "none" && view.bucket !== "waiting")
    .sort(
      (a, b) =>
        BUCKET_RANK[a.view.bucket] - BUCKET_RANK[b.view.bucket] ||
        SECTION_RANK[a.view.section] - SECTION_RANK[b.view.section] ||
        a.index - b.index,
    )
    .slice(0, limit)
    .map(({ item, view }) => ({ item, view }));
}

/** One finished task for "Done today" (`GET /dashboard/work/done`). */
export type DailyWorkDoneEntry = {
  id: string;
  eventName: string;
  /** "Approved purchase order". */
  title: string;
  /** Document number when the event carried one, e.g. "PO-0042". */
  reference: string | null;
  actorName: string | null;
  at: string;
};

export type DailyWorkDoneResponse = {
  items: DailyWorkDoneEntry[];
  count: number;
  asOf: string;
  timezone: string;
};
