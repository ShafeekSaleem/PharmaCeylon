import type { Feather } from "@expo/vector-icons";
import { notificationHeadline, notificationSummary } from "@pharmaceylon/shared";
import type {
  AlertsView,
  NotificationCategory,
  NotificationItem,
  NotificationsResponse,
} from "../api/notifications";
import { type DecisionTarget, entityIdOf, isDecisionKind } from "../approvals/decisions";
import { localDateWords } from "../i18n/dates";
import { t } from "../i18n/words";
import type { PushSetup } from "../push/device";
import { alertsWords as words } from "./alerts.words";

/** How the Alerts tab writes the inbox (M2 #398 Phase 2), from the approved mockup. */

/** Each chip's label is read when it is drawn, in the language chosen then. */
export const ALERT_CHIPS: readonly { view: AlertsView; label: string }[] = [
  {
    view: "all",
    get label() {
      return t(words.chipAll);
    },
  },
  {
    view: "unread",
    get label() {
      return t(words.chipUnread);
    },
  },
  {
    view: "snoozed",
    get label() {
      return t(words.chipSnoozed);
    },
  },
  {
    view: "archived",
    get label() {
      return t(words.chipArchived);
    },
  },
];

/** The number on a chip; "All" shows none, as in the mockup. */
export function chipCount(
  view: AlertsView,
  data: NotificationsResponse | undefined,
): number | null {
  if (!data || view === "all") return null;
  if (view === "unread") return data.unread;
  if (view === "snoozed") return data.snoozed ?? null;
  return data.archived ?? null;
}

export function emptyText(view: AlertsView): string {
  switch (view) {
    case "unread":
      return t(words.emptyUnread);
    case "snoozed":
      return t(words.emptySnoozed);
    case "archived":
      return t(words.emptyArchived);
    default:
      return t(words.emptyAll);
  }
}

/** The second line of a row: the branch, then the details. */
export function alertBody(item: Pick<NotificationItem, "branch" | "message">): string {
  return [item.branch?.name, item.message?.trim()].filter(Boolean).join(" · ");
}

/** Which buttons an opened alert offers. Approve and reject arrive with Approvals (Phase 3). */
export function alertActions(item: Pick<NotificationItem, "archivedAt" | "snoozedUntil">): {
  snooze: boolean;
  archive: boolean;
  restore: boolean;
} {
  const archived = Boolean(item.archivedAt);
  const snoozed = Boolean(item.snoozedUntil) && !archived;
  return { snooze: !archived && !snoozed, archive: !archived, restore: archived };
}

/**
 * The decision a notice asks for, when the phone can make it (M2 #398 Phase 3). The notice's
 * approve action carries the kind, document and branch, or else its task does (`metadata.kind` and
 * `metadata.itemId`); the decision screen reads the document fresh from its module before anything
 * is decided.
 */
export function decisionTargetOf(
  item: Pick<NotificationItem, "actions"> &
    Partial<Pick<NotificationItem, "metadata" | "branchId">>,
): DecisionTarget | null {
  const action = item.actions?.find((a) => a.type === "approve");
  if (action && action.type === "approve") {
    if (!isDecisionKind(action.kind) || !action.entityId || !action.branchId) return null;
    return { kind: action.kind, entityId: action.entityId, branchId: action.branchId };
  }
  // Phase 2 item 6: a decision whose notice has no buttons (supplier returns, prepared
  // deliveries, payouts, stocktakes, held deliveries) still names its task in `metadata`.
  // "Still waiting" reminders name it as `lateFor`.
  const meta = item.metadata as
    | { kind?: unknown; itemId?: unknown; lateFor?: unknown }
    | null
    | undefined;
  if (!meta || typeof meta !== "object" || !item.branchId) return null;
  if (typeof meta.kind !== "string" || !isDecisionKind(meta.kind)) return null;
  const itemId = typeof meta.itemId === "string" ? meta.itemId : meta.lateFor;
  if (typeof itemId !== "string" || !itemId) return null;
  const entityId = entityIdOf(itemId);
  return entityId ? { kind: meta.kind, entityId, branchId: item.branchId } : null;
}

/**
 * The list with an alert opened from a push first, when the picked branch would otherwise hide
 * it (Phase 3 part 2). An alert already in the list stays where it is.
 */
export function withOpened(
  items: NotificationItem[],
  opened: NotificationItem | undefined,
): NotificationItem[] {
  if (!opened || items.some((item) => item.id === opened.id)) return items;
  return [opened, ...items];
}

/** The line under "Push alerts on this phone", when something stops them reaching this phone. */
export function pushNote(setup: PushSetup | null, pushOn: boolean): string | null {
  if (!pushOn) return t(words.pushOff);
  switch (setup?.state) {
    case "blocked":
      return t(words.pushBlocked);
    case "notBuilt":
      return t(words.pushNotBuilt);
    case "unsupported":
      return t(words.pushUnsupported);
    case "failed":
      return t(words.pushFailed);
    default:
      return null;
  }
}

type FeatherName = React.ComponentProps<typeof Feather>["name"];

/**
 * The row's first line (Dec 15): the server's short headline, or the same words worked out here
 * for an API that doesn't send them yet. The branch shows on the second line instead.
 */
export function alertHeadline(
  item: Pick<NotificationItem, "headline" | "title" | "branch">,
): string {
  return item.headline?.trim() || notificationHeadline(item);
}

/** The row's second line: one short line, or the branch alone when the alert has none. */
export function alertSummary(
  item: Pick<
    NotificationItem,
    "summary" | "title" | "message" | "entityType" | "metadata" | "branch"
  >,
): string {
  const line = item.summary === undefined ? notificationSummary(item) : item.summary;
  return [item.branch?.name, line?.trim()].filter(Boolean).join(" · ");
}

/** The full words, shown once an alert is opened. */
export function alertFullText(item: Pick<NotificationItem, "title" | "message">): string {
  return [item.title.trim(), item.message?.trim()].filter(Boolean).join("\n");
}

export type AlertTone = "decide" | "critical" | "warning" | "info";

/** The colour of the row's icon: teal for a decision, then red, amber or grey by severity. */
export function alertTone(
  item: Pick<NotificationItem, "actions" | "severity" | "archivedAt"> &
    Partial<Pick<NotificationItem, "metadata" | "branchId">>,
): AlertTone {
  if (!item.archivedAt && decisionTargetOf(item)) return "decide";
  if (item.severity === "critical") return "critical";
  if (item.severity === "warning") return "warning";
  return "info";
}

const CATEGORY_ICONS: Record<NotificationCategory, FeatherName> = {
  inventory: "package",
  expiry: "clock",
  purchasing: "truck",
  transfers: "repeat",
  stocktakes: "clipboard",
  sales: "shopping-bag",
  compliance: "shield",
  system: "settings",
};

/** The row's icon, by what the alert is about. */
export function alertIcon(item: Pick<NotificationItem, "category">): FeatherName {
  return CATEGORY_ICONS[item.category] ?? "bell";
}

export type AlertDay = { key: string; label: string; items: NotificationItem[] };

function dayKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

/** "Today", "Yesterday", or "Mon 14 Dec" for the heading above a day's alerts. */
export function dayLabel(at: string | number, now: number = Date.now()): string {
  const day = new Date(at);
  const today = new Date(now);
  if (dayKey(day) === dayKey(today)) return t(words.today);
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (dayKey(day) === dayKey(yesterday)) return t(words.yesterday);
  return localDateWords(
    day.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }),
  );
}

/** The list cut into days, newest first, keeping the order it came in (Dec 15 mockups). */
export function groupByDay(
  items: readonly NotificationItem[],
  now: number = Date.now(),
): AlertDay[] {
  const days: AlertDay[] = [];
  for (const item of items) {
    const key = dayKey(new Date(item.createdAt));
    const last = days[days.length - 1];
    if (last && last.key === key) last.items.push(item);
    else days.push({ key, label: dayLabel(item.createdAt, now), items: [item] });
  }
  return days;
}
