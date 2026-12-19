import { queryOptions } from "@tanstack/react-query";
import type { OwnerExpiryRisk } from "@pharmaceylon/shared";
import type { ApiClient } from "./client";

/** Phone plan Phase 3 item 5: stock value expiring in 90 days (`GET /owner/expiry-risk`). */
export function expiryRiskQuery(client: ApiClient, branchId: string | null) {
  return queryOptions<OwnerExpiryRisk>({
    queryKey: ["owner", "expiry-risk", branchId ?? "all"],
    queryFn: ({ signal }) => client.get<OwnerExpiryRisk>("/owner/expiry-risk", { branchId, signal }),
    staleTime: 5 * 60_000,
  });
}
