import {
  type DailyWorkAssigneeCandidate,
  type DailyWorkAuditHistoryEntry,
  type DailyWorkItem,
  formatDayMonth,
  presentWorkItem,
  type WorkCategory,
  type WorkPresentation,
  type WorkSection as WorkListSection,
  WORK_SECTION_ORDER,
  DAILY_WORK_DISMISS_MS,
  isSuggestionKind,
  workStartLabel,
} from "@pharmaceylon/shared";
import { entityIdOf, isDecisionKind } from "../approvals/decisions";
import type { Feather } from "@expo/vector-icons";
import { localDateWords } from "../i18n/dates";
import { type Phrase, t } from "../i18n/words";
import { durationText } from "../ui/format";
import { workWords as words } from "./work.words";

/**
 * How the Daily work tab writes a task (M2 #398 Phase 2): the web's category names, a due label
 * from the mockups, and history lines in plain words.
 */

const CATEGORY_LABELS: Record<WorkCategory, Phrase> = {
  purchasing: words.catPurchasing,
  transfers: words.catTransfers,
  returns: words.catReturns,
  stocktakes: words.catStocktakes,
  counter: words.catCounter,
  inventory: words.catInventory,
  setup: words.catSetup,
  todos: words.catTodos,
};

const CATEGORY_ICONS: Record<WorkCategory, React.ComponentProps<typeof Feather>["name"]> = {
  purchasing: "truck",
  transfers: "repeat",
  returns: "corner-up-left",
  stocktakes: "clipboard",
  counter: "monitor",
  inventory: "package",
  setup: "flag",
  todos: "check-square",
};

/** The icon at the start of a task row (Dec 15 mockups). */
export function categoryIcon(category: WorkCategory): React.ComponentProps<typeof Feather>["name"] {
  return CATEGORY_ICONS[category] ?? "check-square";
}

/** The web's names for task categories (`daily-work-derivations.ts`). */
export function categoryLabel(category: WorkCategory): string {
  const phrase = CATEGORY_LABELS[category];
  return phrase ? t(phrase) : t(words.catOther);
}

/**
 * The chips across the top of the tab. "Needs my decision" (17 Dec 2026) is what the Approvals
 * tab used to list; it shows only to someone who may decide something.
 */
export const WORK_CHIPS = [
  {
    filter: "all",
    get label() {
      return t(words.chipAll);
    },
  },
  {
    filter: "approvals",
    get label() {
      return t(words.chipApprovals);
    },
  },
  {
    filter: "mine",
    get label() {
      return t(words.chipMine);
    },
  },
  {
    filter: "overdue",
    get label() {
      return t(words.chipOverdue);
    },
  },
  {
    filter: "counter",
    get label() {
      return t(words.chipCounter);
    },
  },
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
      return { tone: "danger", text: t(words.dueLate, { duration: durationText(now - due) }) };
    }
    if (dayKey(item.dueAt, timeZone) === dayKey(asOf, timeZone)) {
      return { tone: "plain", text: t(words.dueToday) };
    }
    return {
      tone: "plain",
      text: t(words.dueOn, { date: localDateWords(formatDayMonth(item.dueAt, { timeZone })) }),
    };
  }
  const waited = now - new Date(item.createdAt).getTime();
  return {
    tone: waited >= LONG_WAIT_MS ? "warn" : "plain",
    text: t(words.waiting, { duration: durationText(waited) }),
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

const HISTORY_LABELS: Record<string, Phrase> = {
  "daily_work.assigned": words.histAssigned,
  "daily_work.unassigned": words.histUnassigned,
  "daily_work.priority_set": words.histPrioritySet,
  "daily_work.priority_reset": words.histPriorityReset,
  "daily_work.escalated": words.histEscalated,
  "daily_work.snoozed": words.histSnoozed,
  "daily_work.unsnoozed": words.histUnsnoozed,
};

/** "Escalated by Nimal Perera: Supplier is waiting". */
export function historyLine(entry: DailyWorkAuditHistoryEntry): string {
  const what = t(HISTORY_LABELS[entry.eventName] ?? words.histChanged);
  const line = entry.actorName ? t(words.histBy, { what, name: entry.actorName }) : what;
  const said = entry.payload?.reason ?? entry.payload?.note;
  const reason = typeof said === "string" ? said.trim() : "";
  return reason ? t(words.histReason, { line, reason }) : line;
}

/** How many people the Assign list shows before "Show everyone". */
export const PICKER_TOP = 5;

/**
 * Who shows in the Assign list (phone Work phase 2). The API sends people best first: you, then
 * whoever is on shift, then in today, then with fewer open tasks. The list shows the first five
 * who can take the task; "Show everyone" adds the rest, and a search narrows by name.
 */
export function pickerRows(
  candidates: readonly DailyWorkAssigneeCandidate[],
  opts: { everyone: boolean; search?: string },
): { rows: DailyWorkAssigneeCandidate[]; more: number } {
  const search = (opts.search ?? "").trim().toLowerCase();
  if (opts.everyone) {
    const rows = search
      ? candidates.filter((person) => person.name.toLowerCase().includes(search))
      : [...candidates];
    return { rows, more: 0 };
  }
  const rows = candidates.filter((person) => person.eligible).slice(0, PICKER_TOP);
  return { rows, more: candidates.length - rows.length };
}

/** The name on a row of the Assign list: "Assign to me" for yourself. */
export function pickerName(person: Pick<DailyWorkAssigneeCandidate, "name" | "self">): string {
  return person.self ? t(words.assignToMe) : person.name;
}

/**
 * The line under a name: "Pharmacist · on shift · 3 open", or why they can't take it.
 * Shift and open tasks show only when the API knows them.
 */
export function pickerLine(
  person: Pick<
    DailyWorkAssigneeCandidate,
    "role" | "eligible" | "reason" | "onShift" | "inToday" | "openTasks"
  >,
): string {
  if (!person.eligible) return ineligibleReason(person.reason) ?? t(words.cantTake);
  const parts = [person.role];
  if (person.onShift) parts.push(t(words.onShift));
  else if (person.inToday) parts.push(t(words.inToday));
  if (typeof person.openTasks === "number") {
    parts.push(
      person.openTasks === 0
        ? t(words.nothingOpen)
        : t(words.openCount, { count: person.openTasks }),
    );
  }
  return parts.join(" · ");
}

/**
 * What an Undo sends back: the person, note and due time the task had before. A due time that
 * has passed since is left out, because the API takes only times still ahead.
 */
export function undoAssignment(
  before: Pick<DailyWorkItem, "assignee" | "assignmentNote" | "assignmentDueAt">,
  now: number,
): { assigneeId: string | null; note: string | null; dueAt: string | null } {
  const assigneeId = before.assignee?.id ?? null;
  const due = before.assignmentDueAt ?? null;
  return {
    assigneeId,
    note: assigneeId ? (before.assignmentNote ?? null) : null,
    dueAt: assigneeId && due && Date.parse(due) > now ? due : null,
  };
}

/** The toast after a pick: "Assigned to Nimal", "Assigned to you" or "Taken off". */
export function assignedText(person: { name: string; self?: boolean } | null): string {
  if (!person) return t(words.assignedNobody);
  return person.self ? t(words.assignedYou) : t(words.assignedTo, { name: person.name });
}

/** Explains why someone can't be picked in the Assign list. */
export function ineligibleReason(reason: string | null): string | null {
  switch (reason) {
    case "requester_cannot_approve":
      return t(words.whyRequester);
    case "missing_permission":
      return t(words.whyPermission);
    case "account_disabled":
      return t(words.whyDisabled);
    case "no_branch_role":
      return t(words.whyNoRole);
    default:
      return null;
  }
}

/**
 * Who has the task, for the row's last line: "Done at the counter", the person it is assigned
 * to, "Nobody yet" for an unassigned team task, or whoever the source names.
 */
export function ownerText(
  item: Pick<DailyWorkItem, "where" | "assignee" | "team" | "owner">,
): string {
  if (item.where === "counter") return t(words.ownerCounter);
  if (item.assignee) return item.assignee.name;
  if (item.team) return t(words.ownerNobody);
  return item.owner;
}

/** The pills on the summary card at the top: overdue, due today and approvals waiting. */
export function workSummary(data: { counts: Record<string, number>; dueToday?: number }): {
  open: number;
  overdue: number;
  dueToday: number;
  approvals: number;
} {
  return {
    open: data.counts.all ?? 0,
    overdue: data.counts.overdue ?? 0,
    dueToday: data.dueToday ?? 0,
    approvals: data.counts.approvals ?? 0,
  };
}

/**
 * The number on the Work tab (17 Dec 2026): decisions waiting on this person that they may make,
 * and their own late tasks.
 */
export function workBadgeCount(
  items: readonly Pick<DailyWorkItem, "approval" | "blocked" | "mine" | "overdue">[],
): number {
  return items.filter((item) => (item.approval && !item.blocked) || (item.mine && item.overdue))
    .length;
}

export type WorkRowView = { item: DailyWorkItem; view: WorkPresentation };

export type WorkListGroup = { section: WorkListSection; title: string; rows: WorkRowView[] };

/** The parts' titles in the phone's words; the codes and their order come from the shared rules. */
const SECTION_TITLES: Readonly<Record<WorkListSection, Phrase>> = {
  decision: words.sectionDecision,
  fix: words.sectionFix,
  yours: words.sectionYours,
  suggested: words.sectionSuggested,
  counter: words.sectionCounter,
};

/**
 * The Work list's parts, in order: Needs your decision, Fix first, Your work, At the counter.
 * Inside a part the API's order (most urgent first) is kept. Empty parts are left out.
 */
export function groupBySection(
  items: readonly DailyWorkItem[],
  opts: { now: number; timeZone?: string; viewerId?: string | null },
): WorkListGroup[] {
  const groups = new Map<WorkListSection, WorkRowView[]>();
  for (const item of items) {
    const view = presentWorkItem(item, opts);
    const rows = groups.get(view.section) ?? [];
    rows.push({ item, view });
    groups.set(view.section, rows);
  }
  return WORK_SECTION_ORDER.filter((section) => groups.has(section)).map((section) => ({
    section,
    title: t(SECTION_TITLES[section]),
    rows: groups.get(section)!,
  }));
}

/**
 * What the one button on a row does. Review opens the decision screen for the kinds the phone
 * can decide, and the task's sheet (with its web link) for the rest; Assign opens the sheet on
 * the person picker; Open opens the sheet; Mark done closes a to-do or a routine's run.
 */
export type RowButton =
  | { label: string; go: "decide" }
  | { label: string; go: "details" }
  | { label: string; go: "assign" }
  /** Phase 3b: a suggestion or a stock request opens its form, filled in ("Create order"). */
  | { label: string; go: "start" }
  /** Phase 4: a to-do or a routine's run is marked done from the row, with Undo after. */
  | { label: string; go: "done" };

/** The start button's words by kind, in the phone's words (`workStartLabel` in shared). */
const START_WORDS: Readonly<Record<string, Phrase>> = {
  "reorder.suggest": words.startCreateOrder,
  "stock_request.respond": words.startSend,
  "batch.expiry_plan": words.buttonReview,
};

/** "Create order", "Send" or "Review" on a suggestion; null for a kind with no start button. */
export function startLabel(kind: string): string | null {
  const label = workStartLabel(kind);
  if (!label) return null;
  const phrase = START_WORDS[kind];
  return phrase ? t(phrase) : label;
}

export function rowButton(
  item: Pick<DailyWorkItem, "kind">,
  view: Pick<WorkPresentation, "primaryAction">,
): RowButton | null {
  switch (view.primaryAction) {
    case "review":
      return isDecisionKind(item.kind)
        ? { label: t(words.buttonReview), go: "decide" }
        : { label: t(words.buttonReview), go: "details" };
    case "assign":
      return { label: t(words.buttonAssign), go: "assign" };
    case "open":
      return { label: t(words.buttonOpen), go: "details" };
    case "start": {
      const label = startLabel(item.kind);
      return label ? { label, go: "start" } : { label: t(words.buttonOpen), go: "details" };
    }
    case "done":
      return { label: t(words.buttonMarkDone), go: "done" };
    default:
      return null;
  }
}

/** Where a row's start button goes (phone Work phase 3b). */
export type StartRoute =
  | { pathname: "/new-work"; params: Record<string, string> }
  | { pathname: "/expiry-plan"; params: { branch: string } };

/**
 * "Create order" opens a purchase order for the suggestion's supplier, "Send" opens Send stock
 * answering the other branch's request, and "Review" opens the expiry plan. Null for any other
 * kind.
 */
export function startRoute(
  item: Pick<DailyWorkItem, "id" | "kind">,
  branchId: string,
): StartRoute | null {
  const entityId = entityIdOf(item.id);
  switch (item.kind) {
    case "reorder.suggest":
      return {
        pathname: "/new-work",
        params: { kind: "po", branch: branchId, supplier: entityId },
      };
    case "stock_request.respond":
      return {
        pathname: "/new-work",
        params: { kind: "send", branch: branchId, request: entityId },
      };
    case "batch.expiry_plan":
      return { pathname: "/expiry-plan", params: { branch: branchId } };
    default:
      return null;
  }
}

/** What the sheet offers besides the start button: put a suggestion away, or decline a request. */
export function startSideAction(kind: string): "not_now" | "decline" | null {
  if (isSuggestionKind(kind)) return "not_now";
  if (kind === "stock_request.respond") return "decline";
  return null;
}

/** The summary at the top of Work: "3 to do now", then today's and done counts. */
export function workCounts(
  rows: readonly Pick<WorkRowView, "view">[],
  done: number,
): { now: number; today: number; done: number } {
  return {
    now: rows.filter((row) => row.view.bucket === "now").length,
    today: rows.filter((row) => row.view.bucket === "today").length,
    done,
  };
}

/**
 * When "Not now" brings a suggestion back: a week ahead, less a minute so the API (which allows
 * seven days from when it receives the call) never refuses it.
 */
export function notNowUntil(now: number): Date {
  return new Date(now + DAILY_WORK_DISMISS_MS - 60_000);
}

/** The toast after "Not now": "Put away until Wed 24 Dec". */
export function putAwayText(until: Date, timeZone?: string): string {
  const day = until.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(timeZone ? { timeZone } : {}),
  });
  return t(words.putAwayUntil, { date: localDateWords(day) });
}
