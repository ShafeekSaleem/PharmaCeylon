import { queryOptions } from "@tanstack/react-query";
import {
  permissionGrantFromResponse,
  type MyPermissionsResponse,
  type PermissionGrant,
} from "@pharmaceylon/shared";
import type { AuthUser } from "../auth/auth-api";
import type { ApiClient } from "./client";

/** A branch from `GET /tenant/branches`: only those the person holds a role at. */
export type TenantBranch = {
  id: string;
  code: string;
  name: string;
  city: string | null;
  timezone: string;
};

/** Query keys, one place, so a branch switch can invalidate everything branch-scoped. */
export const queryKeys = {
  me: () => ["me"] as const,
  branches: () => ["branches"] as const,
  myPermissions: (branchId: string | null) => ["my-permissions", branchId ?? "all"] as const,
};

/** `GET /auth/me`: name, email and branch roles for the header and the branch picker. */
export function meQuery(client: ApiClient) {
  return queryOptions<AuthUser>({
    queryKey: queryKeys.me(),
    queryFn: ({ signal }) => client.get<AuthUser>("/auth/me", { branchId: null, signal }),
    staleTime: 5 * 60_000,
  });
}

/** `GET /tenant/branches`, asked with no branch so it lists every branch the person works at. */
export function branchesQuery(client: ApiClient) {
  return queryOptions<TenantBranch[]>({
    queryKey: queryKeys.branches(),
    queryFn: ({ signal }) =>
      client.get<TenantBranch[]>("/tenant/branches", { branchId: null, signal }),
    staleTime: 5 * 60_000,
  });
}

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
