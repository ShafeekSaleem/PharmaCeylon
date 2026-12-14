import { authStore } from "../auth";
import { getAccessToken, getBranchId } from "../auth/session";
import { createApiClient } from "./client";
import { resolveApiBaseUrl } from "./config";

/**
 * The app's API client, reading the in-memory session for the token and branch. A 401 refreshes
 * the access token once and sends the call again; if that fails too, the phone signs out.
 */
export const api = createApiClient({
  baseUrl: resolveApiBaseUrl(),
  getAccessToken,
  getBranchId,
  refreshAccessToken: () => authStore.refreshAccessToken(),
  onUnauthorized: () => void authStore.sessionEnded(),
});

export { createApiClient, isNetworkError, type ApiClient } from "./client";
export { connectAppFocus, createQueryClient } from "./query-client";
export { newIdempotencyKey } from "./idempotency";
export {
  branchesQuery,
  meQuery,
  myPermissionsQuery,
  queryKeys,
  type TenantBranch,
} from "./permissions";
