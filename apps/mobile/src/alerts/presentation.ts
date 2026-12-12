import type { AlertsView, NotificationItem, NotificationsResponse } from "../api/notifications";

/** How the Alerts tab writes the inbox (M2 #398 Phase 2), from the approved mockup. */

export const ALERT_CHIPS: readonly { view: AlertsView; label: string }[] = [
  { view: "all", label: "All" },
  { view: "unread", label: "Unread" },
  { view: "snoozed", label: "Snoozed" },
  { view: "archived", label: "Archived" },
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
      return "You have read everything.";
    case "snoozed":
      return "Nothing snoozed.";
    case "archived":
      return "Nothing archived yet.";
    default:
      return "No alerts.";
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
