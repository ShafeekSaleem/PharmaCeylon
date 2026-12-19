import { queryOptions } from "@tanstack/react-query";
import type { OwnerTargets } from "@pharmaceylon/shared";
import type { ApiClient } from "./client";

/** Phone plan Phase 3 item 5: each branch against its month's target (`GET /owner/targets`). */
export function targetsQuery(client: ApiClient, branchId: string | null) {
  return queryOptions<OwnerTargets>({
    queryKey: ["owner", "targets", branchId ?? "all"],
    queryFn: ({ signal }) => client.get<OwnerTargets>("/owner/targets", { branchId, signal }),
    staleTime: 60_000,
  });
}

/**
 * Sets a branch's sales target for a month, with the web's own route
 * (`PUT /analytics/branch-monthly-targets`, `analytics.manage_targets` at that branch). The
 * branch's manager on the target is left as it is.
 */
export function setMonthlyTarget(
  client: ApiClient,
  branchId: string,
  yearMonth: string,
  targetAmount: number,
): Promise<unknown> {
  return client.put(
    "/analytics/branch-monthly-targets",
    { branchId, yearMonth, targetAmount },
    { branchId },
  );
}
