import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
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
  /** What the notice is about, e.g. `inventory_alert` (its figures are in `metadata`). */
  entityType?: string | null;
  metadata?: unknown;
  /**
   * Dec 15: the phone's one-line words, sent by newer APIs (`notification-phone-words.ts`). The
   * app works them out itself when they are missing, with the same shared helpers.
   */
  headline?: string;
  summary?: string | null;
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
  pages: (scopeKey: string, view: AlertsView) =>
    ["notifications", "pages", scopeKey, view] as const,
  unread: (scopeKey: string) => ["notifications", "unread", scopeKey] as const,
  one: (id: string) => ["notifications", "one", id] as const,
  preferences: () => ["notifications", "preferences"] as const,
};

export function notificationsQuery(client: ApiClient, scopeKey: string, view: AlertsView) {
  return queryOptions<NotificationsResponse>({
    queryKey: notificationKeys.list(scopeKey, view),
    queryFn: ({ signal }) =>
      client.get<NotificationsResponse>("/notifications", {
        query: { status: view, take: ALERTS_PAGE_SIZE, skip: 0, tasks: "exclude" },
        signal,
      }),
  });
}

/** Where the next page of the inbox starts, or `undefined` once every alert is loaded. */
export function nextAlertsSkip(page: NotificationsResponse): number | undefined {
  const next = page.skip + page.items.length;
  return page.items.length > 0 && next < page.filteredTotal ? next : undefined;
}

/**
 * The Alerts tab's list, a page at a time (Dec 14 review): "Show older alerts" reads the next
 * page, so alerts past the newest page can still be opened from the phone.
 */
export function alertPagesQuery(client: ApiClient, scopeKey: string, view: AlertsView) {
  return infiniteQueryOptions({
    queryKey: notificationKeys.pages(scopeKey, view),
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      client.get<NotificationsResponse>("/notifications", {
        query: { status: view, take: ALERTS_PAGE_SIZE, skip: pageParam, tasks: "exclude" },
        signal,
      }),
    getNextPageParam: nextAlertsSkip,
  });
}

/**
 * For the number on the Alerts tab. Alerts shows only things to know (17 Dec 2026): notices that
 * stand for a task are on the Work tab, so the list and this count leave them out
 * (`tasks=exclude`). The API learned the parameter in the same change, so it ships first.
 */
export function unreadCountQuery(client: ApiClient, scopeKey: string) {
  return queryOptions<number>({
    queryKey: notificationKeys.unread(scopeKey),
    queryFn: async ({ signal }) =>
      (
        await client.get<{ unread: number }>("/notifications/unread-count", {
          query: { tasks: "exclude" },
          signal,
        })
      ).unread,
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

/**
 * One alert, read signed in when a push is opened (Phase 3 part 2). Sent with no branch, so the
 * alert opens whichever branch is picked.
 */
export function notificationQuery(client: ApiClient, id: string) {
  return queryOptions<NotificationItem>({
    queryKey: notificationKeys.one(id),
    queryFn: ({ signal }) =>
      client.get<NotificationItem>(`/notifications/${encodeURIComponent(id)}`, {
        branchId: null,
        signal,
      }),
  });
}

/**
 * The parts of Settings › Notifications the phone uses: whether pushes reach this person, and the
 * kinds of alert they get. The kinds are the same switches as on the web, so a change here holds
 * on every device. A switch that was never set reads as on.
 */
export type PushPreference = {
  pushEnabled?: boolean;
  inventoryEnabled?: boolean;
  expiryEnabled?: boolean;
  purchasingEnabled?: boolean;
  transfersEnabled?: boolean;
  stocktakesEnabled?: boolean;
  salesEnabled?: boolean;
  /** Phase 1: no sound or buzz between these times, pharmacy time ("22:00"). Null = none. */
  pushQuietFrom?: string | null;
  pushQuietTo?: string | null;
  /** Phase 1: the branches whose alerts are pushed. Null = every branch. */
  pushBranchIds?: string[] | null;
  /** Phone plan Phase 3: the morning summary at 07:30 and the day-close summary. */
  phoneMorningSummary?: boolean;
  phoneCloseSummary?: boolean;
  /** "20:00" to "23:00", pharmacy time. */
  phoneCloseSummaryTime?: string;
};

export type PreferenceSwitch =
  | "inventoryEnabled"
  | "expiryEnabled"
  | "purchasingEnabled"
  | "transfersEnabled"
  | "stocktakesEnabled"
  | "salesEnabled";

export function pushPreferenceQuery(client: ApiClient) {
  return queryOptions<PushPreference>({
    queryKey: notificationKeys.preferences(),
    queryFn: ({ signal }) =>
      client.get<PushPreference>("/notifications/preferences", { branchId: null, signal }),
  });
}

/** Turns push alerts on or off for every phone this person signs in on. */
export function setPushEnabled(client: ApiClient, pushEnabled: boolean): Promise<PushPreference> {
  return setPreferences(client, { pushEnabled });
}

/** Changes some of the switches, and returns all of them as saved. */
export function setPreferences(
  client: ApiClient,
  change: Partial<PushPreference>,
): Promise<PushPreference> {
  return client.patch<PushPreference>("/notifications/preferences", change, { branchId: null });
}
