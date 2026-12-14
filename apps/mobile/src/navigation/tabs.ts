import { hasPermission } from "@pharmaceylon/shared";

/**
 * The bottom tabs from the approved mockups (M2 #398): Today, Daily work, Approvals, Alerts.
 * Today, Daily work and Alerts are for everyone who can use the app, as on the web. Approvals
 * shows only for someone who may approve at least one of the decision kinds in the current
 * branch scope; the API still checks each decision.
 */
export type TabId = "today" | "work" | "approvals" | "alerts";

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
  tabs.push("alerts");
  return tabs;
}
