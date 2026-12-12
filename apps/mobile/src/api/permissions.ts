import { queryOptions } from "@tanstack/react-query";
import {
  permissionGrantFromResponse,
  type MyPermissionsResponse,
  type PermissionGrant,
} from "@pharmaceylon/shared";
import type { ApiClient } from "./client";

/** Query keys, one place, so a branch switch can invalidate everything branch-scoped. */
export const queryKeys = {
  myPermissions: (branchId: string | null) => ["my-permissions", branchId ?? "all"] as const,
};

/**
 * `GET /tenant/my-permissions` at a branch (or across all the person's branches). The tab bar and
 * Approve buttons read this; the API still checks every request.
 */
export function myPermissionsQuery(client: ApiClient, branchId: string | null) {
  return queryOptions<PermissionGrant>({
    queryKey: queryKeys.myPermissions(branchId),
    queryFn: async ({ signal }) =>
      permissionGrantFromResponse(
        await client.get<MyPermissionsResponse>("/tenant/my-permissions", {
          branchId,
          signal,
        }),
      ),
  });
}
