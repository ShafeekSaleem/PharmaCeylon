import type { NotificationPreferences } from "@/lib/notifications-client";

/** One row per category the backend can actually generate alerts for (see
 *  `NotificationsService.collectOperationalNotifications` for the branch-scoped operational
 *  categories, and `notifyByPermission`'s call sites in admin-users/roles-admin/tenant/
 *  tenant-settings services for the tenant-wide admin ones) — each is gated behind the same
 *  permission the API checks before generating that category, so a role only ever sees a
 *  toggle for something it could realistically receive. `salesEnabled` exists on the
 *  preferences record for a future category but has no generator yet, so it's left out here
 *  rather than showing a toggle that does nothing. */
export type NotificationGroup = "decision" | "stock" | "people";

export const NOTIFICATION_GROUPS: { key: NotificationGroup; title: string }[] = [
  { key: "decision", title: "Needs your decision" },
  { key: "stock", title: "Stock safety" },
  { key: "people", title: "People and settings" },
];

export const NOTIFICATION_PREFERENCE_ROWS: Array<{
  key: keyof NotificationPreferences;
  label: string;
  hint: string;
  permission: string;
  /** Grouped like the dashboard's work queue (UI1 Phase 5). */
  group: NotificationGroup;
}> = [
  {
    key: "inventoryEnabled",
    label: "Low stock",
    hint: "Products below their reorder point and other stock-health warnings",
    permission: "inventory.view",
    group: "stock",
  },
  {
    key: "expiryEnabled",
    label: "Expiry",
    hint: "Batches close to expiry, and expired batches still on the shelf",
    permission: "inventory.view",
    group: "stock",
  },
  {
    key: "purchasingEnabled",
    label: "Purchase orders",
    hint: "Orders to approve, orders the supplier is late with, and deliveries to book in",
    permission: "purchasing.view",
    group: "decision",
  },
  {
    key: "transfersEnabled",
    label: "Transfers",
    hint: "Transfers to approve and stock on its way to you",
    permission: "transfers.view",
    group: "decision",
  },
  {
    key: "stocktakesEnabled",
    label: "Stocktakes",
    hint: "Counts to review, approve or post",
    permission: "stocktakes.use",
    group: "decision",
  },
  {
    key: "complianceEnabled",
    label: "Staff and roles",
    hint: "Someone added, removed, or given a different role or permission",
    permission: "users.view",
    group: "people",
  },
  {
    key: "systemEnabled",
    label: "Branch and pharmacy settings",
    hint: "A branch or a pharmacy-wide setting changed",
    permission: "tenant.management",
    group: "people",
  },
];

/** The preference keys a person with these permissions sees a toggle for. */
export function notificationKeysFor(
  permissionKeys: readonly string[],
): (keyof NotificationPreferences)[] {
  return NOTIFICATION_PREFERENCE_ROWS.filter((row) => permissionKeys.includes(row.permission)).map(
    (row) => row.key,
  );
}
