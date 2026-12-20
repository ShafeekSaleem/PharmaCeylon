import { queryOptions } from "@tanstack/react-query";
import type { CustomerLoyaltyResponse, LoyaltyLedgerPage } from "@pharmaceylon/shared";
import type { ApiClient } from "./client";

/** A customer from the counter's customer search (`GET /customers?q=`); active records only. */
export type CustomerHit = {
  id: string;
  fullName: string;
  phone: string | null;
};

export type CustomerSearch = { by: "phone" | "name"; text: string };

/** The most customers one search lists. */
export const CUSTOMER_SEARCH_TAKE = 20;

/** How many points rows "Recent points" shows. */
export const LEDGER_PAGE_SIZE = 10;

/**
 * Phone plan Phase 4 item 5: find a customer by phone or name, read only. Customers and their
 * points belong to the whole pharmacy; the picked branch rides in `x-branch-id` as on the other
 * owner reads, so `customers.view` is checked there ("All branches" checks any branch). The API
 * matches the text against name, phone and email as stored. Not kept for offline.
 */
export function customerSearchQuery(
  client: ApiClient,
  branchId: string | null,
  search: CustomerSearch,
) {
  return queryOptions<CustomerHit[]>({
    queryKey: ["owner", "loyalty-customers", branchId ?? "all", search.by, search.text],
    queryFn: ({ signal }) =>
      client.get<CustomerHit[]>("/customers", {
        branchId,
        signal,
        query: { q: search.text, take: CUSTOMER_SEARCH_TAKE },
      }),
    staleTime: 30_000,
  });
}

/** Tier, points, expiring points and progress (`GET /customers/:id/loyalty`, `loyalty.view`). */
export function customerLoyaltyQuery(
  client: ApiClient,
  branchId: string | null,
  customerId: string,
) {
  return queryOptions<CustomerLoyaltyResponse>({
    queryKey: ["owner", "loyalty-member", branchId ?? "all", customerId],
    queryFn: ({ signal }) =>
      client.get<CustomerLoyaltyResponse>(
        `/customers/${encodeURIComponent(customerId)}/loyalty`,
        { branchId, signal },
      ),
    staleTime: 30_000,
  });
}

/**
 * The newest points rows (`GET /customers/:id/loyalty/ledger`, `loyalty.view`). Only for someone
 * who has a membership: the API answers 404 for a customer who never joined.
 */
export function loyaltyLedgerQuery(
  client: ApiClient,
  branchId: string | null,
  customerId: string,
) {
  return queryOptions<LoyaltyLedgerPage>({
    queryKey: ["owner", "loyalty-ledger", branchId ?? "all", customerId],
    queryFn: ({ signal }) =>
      client.get<LoyaltyLedgerPage>(
        `/customers/${encodeURIComponent(customerId)}/loyalty/ledger`,
        { branchId, signal, query: { page: 1, pageSize: LEDGER_PAGE_SIZE } },
      ),
    staleTime: 30_000,
  });
}
