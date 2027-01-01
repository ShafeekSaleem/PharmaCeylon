import type { LoyaltyMemberBadge } from "@pharmaceylon/shared";
import { apiJson } from "@/lib/auth-client";
import { loyaltyApi } from "./loyalty/loyalty-api";
import type { CustomerListItem, CustomerListResponse, CustomerPanelFilters, CustomerSort } from "./types";
import { exportCustomersCsv, type CsvLoyalty } from "./utils";

/** The API's largest page, and the most customers one badges call takes. */
const EXPORT_PAGE_SIZE = 100;

export type CustomerFilters = { q: string; status: string; panel: CustomerPanelFilters; sort: CustomerSort | null };

/** The directory's query for these filters and order, without the page. */
export function directoryParams(filters: CustomerFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.q.trim()) params.set("q", filters.q.trim());
  if (filters.status !== "all") params.set("status", filters.status);
  for (const [name, value] of Object.entries(filters.panel)) {
    if (value) params.set(name, value);
  }
  if (filters.sort) {
    params.set("sort", filters.sort.key);
    params.set("dir", filters.sort.dir);
  }
  return params;
}

/** The members among these badges, as the export's rewards columns want them. */
export function csvLoyalty(badges: Iterable<LoyaltyMemberBadge>): Map<string, CsvLoyalty> {
  return new Map(
    [...badges]
      .filter((b) => b.status === "active")
      .map((b) => [
        b.customerId,
        { tier: b.tier?.name ?? null, pointsBalance: b.pointsBalance, qualifyingSpend: b.qualifyingSpend },
      ]),
  );
}

/**
 * Every customer the filters match, not only the page on screen, read a page at a time. Stops with
 * an error if any page fails, so an export is never silently short.
 */
export async function exportAllCustomers(filters: CustomerFilters, withRewards: boolean): Promise<number> {
  const rows: CustomerListItem[] = [];
  const badges: LoyaltyMemberBadge[] = [];
  for (let page = 1; ; page += 1) {
    const params = directoryParams(filters);
    params.set("page", String(page));
    params.set("pageSize", String(EXPORT_PAGE_SIZE));
    const res = await apiJson<CustomerListResponse>(`/customers/directory?${params.toString()}`);
    rows.push(...res.items);
    if (withRewards && res.items.length > 0) {
      badges.push(...(await loyaltyApi.badges(res.items.map((r) => r.id))).items);
    }
    if (res.items.length < EXPORT_PAGE_SIZE || rows.length >= res.total) break;
  }
  exportCustomersCsv(rows, withRewards ? csvLoyalty(badges) : undefined);
  return rows.length;
}
