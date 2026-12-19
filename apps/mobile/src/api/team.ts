import { queryOptions } from "@tanstack/react-query";
import type { OwnerTeam } from "@pharmaceylon/shared";
import type { ApiClient } from "./client";

/**
 * Phone plan Phase 3 item 3: who is working (`GET /owner/team`), for the picked branch or all.
 * Read when opened, not kept for offline.
 */
export function teamQuery(client: ApiClient, branchId: string | null) {
  return queryOptions<OwnerTeam>({
    queryKey: ["owner", "team", branchId ?? "all"],
    queryFn: ({ signal }) => client.get<OwnerTeam>("/owner/team", { branchId, signal }),
    staleTime: 30_000,
  });
}

/**
 * Signs a staff member out of every browser, phone and counter: the web's Users › "Sign out
 * everywhere" (`POST /admin/users/:id/force-logout`, `users.manage` at the branch). Asked at
 * their branch. Never retried automatically.
 */
export function signOutEverywhere(
  client: ApiClient,
  userId: string,
  branchId: string,
): Promise<{ ok: boolean; counterSessionsEnded?: number }> {
  return client.post(`/admin/users/${encodeURIComponent(userId)}/force-logout`, undefined, {
    branchId,
  });
}
