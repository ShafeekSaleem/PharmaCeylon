import { getAccessToken, getBranchId } from "../auth/session";
import { createApiClient } from "./client";
import { resolveApiBaseUrl } from "./config";

/** The app's API client, reading the in-memory session for the token and branch. */
export const api = createApiClient({
  baseUrl: resolveApiBaseUrl(),
  getAccessToken,
  getBranchId,
});

export { createApiClient, isNetworkError, type ApiClient } from "./client";
export { createQueryClient } from "./query-client";
export { newIdempotencyKey } from "./idempotency";
export { myPermissionsQuery, queryKeys } from "./permissions";
