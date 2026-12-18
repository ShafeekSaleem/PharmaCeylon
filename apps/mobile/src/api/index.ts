import { authStore } from "../auth";
import { getAccessToken, getBranchId } from "../auth/session";
import { createApiClient } from "./client";
import { resolveApiBaseUrl } from "./config";
import { createConnectionMonitor, healthProbe } from "./connection";

/**
 * Whether the phone can reach PharmaCeylon (Phase 0): every call reports to it, and it looks at
 * the API's `/health` while the app is on screen. `app/_layout.tsx` starts it.
 */
export const connection = createConnectionMonitor({ probe: healthProbe(resolveApiBaseUrl()) });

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
  onReachability: connection.report,
});

export { createApiClient, isNetworkError, isTimeoutError, type ApiClient } from "./client";
export { useConnection, type Connection } from "./connection";
export { connectAppFocus, createQueryClient } from "./query-client";
export { newIdempotencyKey } from "./idempotency";
export {
  branchesQuery,
  meQuery,
  myPermissionsQuery,
  queryKeys,
  type TenantBranch,
} from "./permissions";
