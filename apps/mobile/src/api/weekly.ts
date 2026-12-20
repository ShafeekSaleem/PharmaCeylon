import { queryOptions } from "@tanstack/react-query";
import type { OwnerWeekly } from "@pharmaceylon/shared";
import type { ApiClient } from "./client";

/**
 * Phone plan Phase 4 item 3: the weekly report (`GET /owner/weekly`), the last complete week
 * unless a week (its Monday) is given. The picked branch narrows it. Not kept for offline.
 */
export function weeklyQuery(client: ApiClient, branchId: string | null, week?: string) {
  return queryOptions<OwnerWeekly>({
    queryKey: ["owner", "weekly", branchId ?? "all", week ?? "last"],
    queryFn: ({ signal }) =>
      client.get<OwnerWeekly>("/owner/weekly", {
        branchId,
        signal,
        query: week ? { week } : undefined,
      }),
    staleTime: 5 * 60_000,
  });
}
