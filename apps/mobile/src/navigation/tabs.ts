import { hasPermission } from "@pharmaceylon/shared";

/**
 * The bottom tabs (17 Dec 2026, phone Work list phase 1): Today, Work, Stock, Alerts. Approvals
 * is no longer a tab of its own: decisions are the "Needs your decision" part of Work. Today,
 * Work and Alerts are for everyone who can use the app, as on the web. Stock (Dec 15 mockups)
 * shows for someone who may view stock there, as the web's Inventory page does.
 */
export type TabId = "today" | "work" | "stock" | "alerts";

export const STOCK_PERMISSIONS = ["inventory.view"] as const;

/** Someone holding one of these may make at least one kind of decision on the phone. */
export const APPROVAL_PERMISSIONS = [
  "returns.approve",
  "purchasing.approve",
  "transfers.approve",
  "inventory.write_off",
  "suppliers.pay",
  "stocktakes.review",
] as const;

/** Whether Work shows the "Needs my decision" chip; the API still checks each decision. */
export function canDecide(permissionKeys: readonly string[]): boolean {
  return hasPermission(permissionKeys, APPROVAL_PERMISSIONS);
}

export function visibleTabs(permissionKeys: readonly string[]): TabId[] {
  const tabs: TabId[] = ["today", "work"];
  if (hasPermission(permissionKeys, STOCK_PERMISSIONS)) {
    tabs.push("stock");
  }
  tabs.push("alerts");
  return tabs;
}
