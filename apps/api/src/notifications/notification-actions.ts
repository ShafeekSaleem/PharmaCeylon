import type { DailyWorkKind, HoursException, WeeklyHours, Weekday } from "@pharmaceylon/shared";
import { WEEKDAYS } from "@pharmaceylon/shared";
import { businessDateKey, startOfBusinessDay } from "../common/business-date.util";

/**
 * Owner decision D1 (N1 #391): these decisions get Approve and Reject on the notification
 * itself. The buttons call the module's own approval (same confirm step, reason and
 * self-approval block); nothing is decided by changing a notification. Every other kind
 * only opens its page.
 */
export const QUICK_DECISION_KINDS: readonly DailyWorkKind[] = [
  "sale_refund.approve",
  "purchase_order.approve",
  "transfer.approve",
  "held_adjustment.approve",
];

export type NotificationAction =
  | { type: "open"; label: string; href: string }
  | {
      type: "approve" | "reject";
      /** The Daily work kind the decision belongs to; the client picks the module's dialog by it. */
      kind: DailyWorkKind;
      /** The document the module's approve / reject call takes. */
      entityId: string;
      branchId: string;
    }
  | {
      /** N1 review: hand the task to someone at the branch (owners and managers only). */
      type: "assign";
      /** The Daily work task (`/dashboard/work/:itemId`). */
      itemId: string;
      branchId: string;
    };

type ActionSource = {
  actionLabel: string | null;
  actionHref: string | null;
  entityId: string | null;
  branchId: string | null;
  requiresAction: boolean;
  resolvedAt: Date | null;
  metadata: unknown;
};

/** What the person can do from this notification, in the order the buttons show. */
export function notificationActions(
  row: ActionSource,
  opts: { canAssign?: (branchId: string) => boolean } = {},
): NotificationAction[] {
  const actions: NotificationAction[] = [];
  const kind = workKind(row.metadata);
  if (
    kind &&
    (QUICK_DECISION_KINDS as readonly string[]).includes(kind) &&
    row.requiresAction &&
    !row.resolvedAt &&
    row.entityId &&
    row.branchId
  ) {
    for (const type of ["approve", "reject"] as const) {
      actions.push({ type, kind, entityId: row.entityId, branchId: row.branchId });
    }
  }
  const itemId = workTaskId(row.metadata);
  if (itemId && row.branchId && !row.resolvedAt && opts.canAssign?.(row.branchId)) {
    actions.push({ type: "assign", itemId, branchId: row.branchId });
  }
  if (row.actionHref) {
    actions.push({ type: "open", label: row.actionLabel ?? "Open", href: row.actionHref });
  }
  return actions;
}

/** The Daily work kind a task notification was built from, if it was. */
export function workKind(metadata: unknown): DailyWorkKind | null {
  if (!metadata || typeof metadata !== "object") return null;
  const kind = (metadata as { kind?: unknown }).kind;
  return typeof kind === "string" ? (kind as DailyWorkKind) : null;
}

/** The Daily work task id a task notification was built from, if it was. */
export function workTaskId(metadata: unknown): string | null {
  if (!metadata || typeof metadata !== "object") return null;
  const itemId = (metadata as { itemId?: unknown }).itemId;
  return typeof itemId === "string" && itemId ? itemId : null;
}

/**
 * The Daily work task a notification stands for: `operational:<branch>:work:<itemId>:<kind>`.
 * Snoozing such a notification snoozes the task, so the dashboard and the bell agree.
 */
export function workItemId(dedupeKey: string, branchId: string | null): string | null {
  if (!branchId) return null;
  const prefix = `operational:${branchId}:work:`;
  if (!dedupeKey.startsWith(prefix)) return null;
  const rest = dedupeKey.slice(prefix.length);
  const cut = rest.lastIndexOf(":");
  return cut > 0 ? rest.slice(0, cut) : null;
}

export const SNOOZE_PRESETS = ["1h", "tomorrow", "3d"] as const;
export type SnoozePreset = (typeof SNOOZE_PRESETS)[number];
/** The same ceiling as a Daily work snooze (W11 decision, 7 Dec 2026). */
export const NOTIFICATION_SNOOZE_MAX_MS = 3 * 24 * 60 * 60_000;
/** "Tomorrow" when the branch has no opening time for that day. */
const FALLBACK_OPENING = "08:00";

export type BranchClock = {
  timeZone: string;
  hours: { weekly?: WeeklyHours; exceptions?: ReadonlyArray<HoursException> } | null;
};

/** When a preset snooze ends: in 1 hour, at tomorrow's branch opening, or in 3 days. */
export function snoozeUntil(preset: SnoozePreset, branch: BranchClock, now = new Date()): Date {
  if (preset === "1h") return new Date(now.getTime() + 60 * 60_000);
  if (preset === "3d") return new Date(now.getTime() + NOTIFICATION_SNOOZE_MAX_MS);
  const tomorrowKey = businessDateKey(branch.timeZone, new Date(now.getTime() + 24 * 60 * 60_000));
  const opening = openingTime(branch.hours, tomorrowKey) ?? FALLBACK_OPENING;
  const [h, m] = opening.split(":").map(Number);
  const midnight = startOfBusinessDay(branch.timeZone, tomorrowKey);
  return new Date(midnight.getTime() + ((h ?? 8) * 60 + (m ?? 0)) * 60_000);
}

/** The first opening time on a branch-local date, from its exceptions or its weekly hours. */
export function openingTime(hours: BranchClock["hours"], dateKey: string): string | null {
  if (!hours) return null;
  const exception = hours.exceptions?.find((entry) => entry.date === dateKey);
  const weekday = WEEKDAYS[(new Date(`${dateKey}T00:00:00Z`).getUTCDay() + 6) % 7] as Weekday;
  const day = exception?.hours ?? hours.weekly?.[weekday];
  if (!day || day.mode !== "hours") return null;
  const first = [...day.ranges].sort((a, b) => a.opens.localeCompare(b.opens))[0];
  return first?.opens ?? null;
}
