import { queryOptions } from "@tanstack/react-query";
import type { OwnerPayables } from "@pharmaceylon/shared";
import type { ApiClient } from "./client";

/**
 * Phone plan Phase 3 item 2: what is owed to each supplier, owners only
 * (`GET /owner/payments-due`). The picked branch narrows it; "All branches" sends none. Read
 * when opened, not kept for offline.
 */
export function paymentsDueQuery(client: ApiClient, branchId: string | null) {
  return queryOptions<OwnerPayables>({
    queryKey: ["owner", "payments-due", branchId ?? "all"],
    queryFn: ({ signal }) => client.get<OwnerPayables>("/owner/payments-due", { branchId, signal }),
    staleTime: 60_000,
  });
}
