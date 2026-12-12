import type { DailyWorkItem } from "@pharmaceylon/shared";
import { apiJson } from "./auth-client";
import { DISPLAY_LOCALE } from "@pharmaceylon/shared";

export type NotificationCategory =
  | "inventory"
  | "expiry"
  | "purchasing"
  | "transfers"
  | "stocktakes"
  | "sales"
  | "compliance"
  | "system";

export type NotificationItem = {
  id: string;
  branchId: string | null;
  category: NotificationCategory;
  severity: "info" | "warning" | "critical";
  title: string;
  message: string | null;
  actionLabel: string | null;
  actionHref: string | null;
  requiresAction: boolean;
  readAt: string | null;
  /** N1 #391: set while snoozed; it comes back unread at this time. */
  snoozedUntil?: string | null;
  /** Set once dismissed (Archived tab). */
  archivedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  branch: { id: string; name: string; code: string } | null;
  /** What the notification offers, in button order (approve / reject for D1 decisions, then open). */
  actions?: NotificationAction[];
};

/** The decisions that get Approve and Reject on the notification itself (owner decision D1). */
export type DecisionKind =
  | "sale_refund.approve"
  | "purchase_order.approve"
  | "transfer.approve"
  | "held_adjustment.approve";

export type NotificationAction =
  | { type: "open"; label: string; href: string }
  | {
      type: "approve" | "reject";
      kind: DecisionKind;
      entityId: string;
      branchId: string;
    }
  | { type: "assign"; itemId: string; branchId: string };

export type AssignAction = Extract<NotificationAction, { type: "assign" }>;

export type DecisionAction = Extract<NotificationAction, { type: "approve" | "reject" }>;

export type SnoozePreset = "1h" | "tomorrow" | "3d";
export type SnoozeChoice = { preset: SnoozePreset } | { until: string };
export type BulkNotificationAction = "read" | "unread" | "archive" | "restore" | "snooze";
export type BulkResult = { done: string[]; failed: Array<{ id: string; reason: string }> };
/** The API refuses a snooze longer than this (and any snooze of overdue or blocked work). */
export const NOTIFICATION_SNOOZE_MAX_MS = 3 * 24 * 60 * 60 * 1000;

export type NotificationsResponse = {
  items: NotificationItem[];
  filteredTotal: number;
  total: number;
  unread: number;
  actionRequired: number;
  snoozed?: number;
  archived?: number;
  skip: number;
  take: number;
};

export type NotificationPreferences = {
  inventoryEnabled: boolean;
  expiryEnabled: boolean;
  purchasingEnabled: boolean;
  transfersEnabled: boolean;
  stocktakesEnabled: boolean;
  salesEnabled: boolean;
  complianceEnabled: boolean;
  systemEnabled: boolean;
  /** N1 #391: a banner on the desktop counter for new critical alerts. */
  desktopBannerEnabled: boolean;
  /** Categories whose critical alerts are emailed at once (resolved by the API, so a person
   *  still on their role's default sees what that default is). */
  emailCategories: NotificationCategory[];
  /** True while the person has never chosen, and the role default applies. */
  emailCategoriesDefault?: boolean;
  emailDigestEnabled: boolean;
  /** "20:00" that evening, or "07:00" the next morning. */
  emailDigestTime: DigestTime;
  /** Every day at emailDigestTime, or every Monday at 07:00 for the week before. */
  emailDigestFrequency: DigestFrequency;
};

export type DigestTime = "20:00" | "07:00";
export type DigestFrequency = "daily" | "weekly";

/** What Settings › Notifications saves: the switches, never the stored row's other fields. */
export type NotificationPreferencesInput = Omit<NotificationPreferences, "emailCategoriesDefault">;

export function fetchNotifications(query = "take=30") {
  return apiJson<NotificationsResponse>(`/notifications?${query}`);
}

export function fetchUnreadCount() {
  return apiJson<{ unread: number }>("/notifications/unread-count");
}

export function markNotificationRead(id: string) {
  return apiJson<NotificationItem>(`/notifications/${id}/read`, {
    method: "PATCH",
    body: "{}",
  });
}

export function markAllNotificationsRead() {
  return apiJson<{ updated: number }>("/notifications/read-all", {
    method: "PATCH",
    body: "{}",
  });
}

export function archiveNotification(id: string) {
  return apiJson<NotificationItem>(`/notifications/${id}/archive`, {
    method: "PATCH",
    body: "{}",
  });
}

function patch<T>(path: string, body: unknown = {}) {
  return apiJson<T>(path, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function markNotificationUnread(id: string) {
  return patch<NotificationItem>(`/notifications/${id}/unread`);
}

export function restoreNotification(id: string) {
  return patch<NotificationItem>(`/notifications/${id}/restore`);
}

export function snoozeNotification(id: string, choice: SnoozeChoice) {
  return patch<NotificationItem>(`/notifications/${id}/snooze`, choice);
}

export function unsnoozeNotification(id: string) {
  return patch<NotificationItem>(`/notifications/${id}/unsnooze`);
}

/** One action on up to 100 notifications; each is done on its own and failures come back. */
export function bulkNotifications(
  ids: string[],
  action: BulkNotificationAction,
  choice?: SnoozeChoice,
) {
  return patch<BulkResult>("/notifications/bulk", { ids, action, ...(choice ?? {}) });
}

export function fetchNotificationPreferences() {
  return apiJson<NotificationPreferences>("/notifications/preferences");
}

export function saveNotificationPreferences(
  preferences: NotificationPreferencesInput,
) {
  return apiJson<NotificationPreferences>("/notifications/preferences", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(preferences),
  });
}

export function relativeNotificationTime(value: string) {
  const elapsed = Date.now() - new Date(value).getTime();
  const minutes = Math.max(0, Math.floor(elapsed / 60_000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Intl.DateTimeFormat(DISPLAY_LOCALE, {
    day: "numeric",
    month: "short",
  }).format(new Date(value));
}

/** N1 review: the live Daily work task behind a notification, for "Assign to". */
export function fetchNotificationTask(id: string) {
  return apiJson<DailyWorkItem>(`/notifications/${encodeURIComponent(id)}/task`);
}
