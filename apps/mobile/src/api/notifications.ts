import { queryOptions } from "@tanstack/react-query";
import type { ApiClient } from "./client";

/**
 * The Alerts tab's inbox (M2 #398 Phase 2): the same `/notifications` endpoints as the web's
 * bell. Calls follow the picked branch scope; with "All branches" no `x-branch-id` is sent, so
 * the API lists every branch the person works at plus notices that belong to no branch.
 *
 * The shapes match the web's `apps/web/src/lib/notifications-client.ts`. A notice's approve and
 * reject actions open the phone's own decision screen (Phase 3); the decision itself is the
 * module's own call, never a change to the notice.
 */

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
  snoozedUntil?: string | null;
  archivedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  branch: { id: string; name: string; code: string } | null;
  /** What the person can do from the notice (`notification-actions.ts` on the API). */
  actions?: NotificationAction[];
};

export type NotificationAction =
  | { type: "open"; label: string; href: string }
  | { type: "approve" | "reject"; kind: string; entityId: string; branchId: string }
  | { type: "assign"; itemId: string; branchId: string };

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

/** The chips on the Alerts tab. */
export type AlertsView = "all" | "unread" | "snoozed" | "archived";

/** How many alerts one page of the inbox shows. */
export const ALERTS_PAGE_SIZE = 50;

export const notificationKeys = {
  all: () => ["notifications"] as const,
  list: (scopeKey: string, view: AlertsView) => ["notifications", "list", scopeKey, view] as const,
  unread: (scopeKey: string) => ["notifications", "unread", scopeKey] as const,
};

export function notificationsQuery(client: ApiClient, scopeKey: string, view: AlertsView) {
  return queryOptions<NotificationsResponse>({
    queryKey: notificationKeys.list(scopeKey, view),
    queryFn: ({ signal }) =>
      client.get<NotificationsResponse>("/notifications", {
        query: { status: view, take: ALERTS_PAGE_SIZE, skip: 0 },
        signal,
      }),
  });
}

/** For the number on the Alerts tab. */
export function unreadCountQuery(client: ApiClient, scopeKey: string) {
  return queryOptions<number>({
    queryKey: notificationKeys.unread(scopeKey),
    queryFn: async ({ signal }) =>
      (await client.get<{ unread: number }>("/notifications/unread-count", { signal })).unread,
    refetchInterval: 60_000,
  });
}

export type AlertAction = "read" | "archive" | "restore" | "snooze";

/** One change to one alert. A snooze is always an hour from the phone ("Snooze 1 h"). */
export function changeAlert(client: ApiClient, id: string, action: AlertAction): Promise<unknown> {
  const path = `/notifications/${encodeURIComponent(id)}/${action}`;
  return action === "snooze" ? client.patch(path, { preset: "1h" }) : client.patch(path);
}

/** Mark every alert in the picked scope read. */
export function markAllAlertsRead(client: ApiClient): Promise<unknown> {
  return client.patch("/notifications/read-all");
}
