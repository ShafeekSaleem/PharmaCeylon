import { queryOptions } from "@tanstack/react-query";
import type { OwnerCashByCounter } from "@pharmaceylon/shared";
import type { ApiClient } from "./client";

/**
 * Phone plan Phase 3 item 2: cash per counter and shift for a day (`GET /owner/cash`), today
 * unless a day is given. The picked branch narrows it. Read when opened, not kept for offline.
 */
export function cashByCounterQuery(client: ApiClient, branchId: string | null, date?: string) {
  return queryOptions<OwnerCashByCounter>({
    queryKey: ["owner", "cash", branchId ?? "all", date ?? "today"],
    queryFn: ({ signal }) =>
      client.get<OwnerCashByCounter>("/owner/cash", {
        branchId,
        signal,
        query: date ? { date } : undefined,
      }),
    staleTime: 30_000,
  });
}
