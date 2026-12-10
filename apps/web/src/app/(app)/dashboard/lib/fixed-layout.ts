import type { DashboardRole } from "./dashboard-role";

/** Registry widgets reserved for fixed placement, if a role has any. */
export const FIXED_WIDGET_KEYS: Record<DashboardRole, readonly string[]> = {
  owner: [],
  manager: [],
  pharmacist: [],
  cashier: [],
  inventory_clerk: [],
};

export function isFixedWidget(role: DashboardRole, key: string): boolean {
  return FIXED_WIDGET_KEYS[role].includes(key);
}

export const WORK_PAGE_SIZE = 8;

/** The owner/manager queue reads this many items at once (the API's largest page) and pages them
 *  itself, so its groups are drawn over the whole queue rather than one server page of 8. */
export const WORK_FETCH_SIZE = 100;
