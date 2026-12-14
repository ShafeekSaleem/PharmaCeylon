import type { ApiClient } from "../api/client";

/** `GET /auth/me` and the `user` in a login or refresh answer. */
export type AuthUser = {
  id: string;
  tenantId: string;
  tenantCode?: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  roles: string[];
  branchRoles: { branchId: string; role: string }[];
};

export type AuthTokens = {
  user: AuthUser;
  accessToken: string;
  refreshToken: string;
  accessTtlSeconds: number;
  refreshTtlSeconds: number;
};

/**
 * Sign-in calls (M2 #398 Phase 1). They go through a client with no token and no branch: the
 * login names the app as a phone so the API lists it as one and keeps it for a week without use,
 * and the refresh token travels in the body because a phone has no cookies.
 */
export function createAuthApi(client: ApiClient) {
  return {
    login(email: string, password: string): Promise<AuthTokens> {
      return client.post<AuthTokens>(
        "/auth/login",
        { email: email.trim(), password, client: "phone" },
        { branchId: null },
      );
    },
    refresh(refreshToken: string): Promise<AuthTokens> {
      return client.post<AuthTokens>("/auth/refresh", { refreshToken }, { branchId: null });
    },
    /**
     * "Forgot password?": the API emails a link to reset it, which opens the web back office.
     * The answer is the same whether or not the address has an account.
     */
    requestPasswordReset(email: string): Promise<void> {
      return client.post<void>(
        "/auth/password-reset/request",
        { email: email.trim() },
        { branchId: null },
      );
    },
    /** Revokes this phone's session. Needs a live access token, as the web's logout does. */
    logout(accessToken: string, refreshToken: string): Promise<void> {
      return client.post<void>(
        "/auth/logout",
        { refreshToken },
        { branchId: null, headers: { Authorization: `Bearer ${accessToken}` } },
      );
    },
  };
}

export type AuthApi = ReturnType<typeof createAuthApi>;

/** "Nimal" from "Nimal Perera", for "Welcome back, Nimal". */
export function firstNameOf(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? "";
}
