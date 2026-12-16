import { hasPermission } from "@pharmaceylon/shared";

/**
 * The bottom tabs from the approved mockups (M2 #398): Today, Daily work, Approvals, Stock, Alerts.
 * Today, Daily work and Alerts are for everyone who can use the app, as on the web. Approvals
 * shows only for someone who may approve at least one of the decision kinds in the current
 * branch scope; the API still checks each decision. Stock (Dec 15 mockups) shows for someone who
 * may view stock there, as the web's Inventory page does.
 */
export type TabId = "today" | "work" | "approvals" | "stock" | "alerts";

export const STOCK_PERMISSIONS = ["inventory.view"] as const;

export const APPROVAL_PERMISSIONS = [
  "returns.approve",
  "purchasing.approve",
  "transfers.approve",
  "inventory.write_off",
  "suppliers.pay",
  "stocktakes.review",
] as const;

export function visibleTabs(permissionKeys: readonly string[]): TabId[] {
  const tabs: TabId[] = ["today", "work"];
  if (hasPermission(permissionKeys, APPROVAL_PERMISSIONS)) {
    tabs.push("approvals");
  }
  if (hasPermission(permissionKeys, STOCK_PERMISSIONS)) {
    tabs.push("stock");
  }
  tabs.push("alerts");
  return tabs;
}
