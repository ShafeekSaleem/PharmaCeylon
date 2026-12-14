import { useSyncExternalStore } from "react";
import { createApiClient } from "../api/client";
import { resolveApiBaseUrl } from "../api/config";
import { pushDevice } from "../push";
import { createAuthApi } from "./auth-api";
import { type AuthState, createAuthStore } from "./auth-store";
import * as storage from "./secure-store";
import * as session from "./session";

const signInClient = createApiClient({ baseUrl: resolveApiBaseUrl() });

/** Sign-in calls, through a client with no token or branch. */
export const authApi = createAuthApi(signInClient);

/** The app's one auth store. */
export const authStore = createAuthStore({
  authApi,
  storage,
  session,
  // The phone stops getting this person's push alerts before the session ends.
  beforeSignOut: (accessToken) => pushDevice.forget(signInClient, accessToken),
});

export function useAuth(): AuthState {
  return useSyncExternalStore(authStore.subscribe, authStore.getState, authStore.getState);
}

export type { AuthState, AuthStatus } from "./auth-store";
export type { AuthUser } from "./auth-api";
