import { ApiError } from "@pharmaceylon/shared";
import { NETWORK_ERROR_STATUS } from "../api/client";
import { type AuthApi, firstNameOf } from "./auth-api";
import { sessionIdOfRefreshToken } from "./session-id";

/**
 * Where the person stands with the app (M2 #398 Phase 1):
 * - `loading`: reading the phone's secure store at launch;
 * - `signedOut`: no refresh token on the phone;
 * - `needsLockSetup`: signed in, but the phone lock isn't turned on yet. Signing in always ends
 *   here, because the lock guards the app (D2);
 * - `locked`: signed in, waiting for fingerprint, face or phone PIN;
 * - `unlocked`: the app is open.
 */
export type AuthStatus = "loading" | "signedOut" | "needsLockSetup" | "locked" | "unlocked";

export type AuthState = {
  status: AuthStatus;
  /** For "Welcome back, Nimal". */
  firstName: string | null;
  /** Why the person was signed out, shown on the sign-in screen once. */
  notice: string | null;
};

export type AuthStorage = {
  readRefreshToken(): Promise<string | null>;
  saveRefreshToken(token: string): Promise<void>;
  readPhoneLockOn(): Promise<boolean>;
  savePhoneLockOn(on: boolean): Promise<void>;
  readFirstName(): Promise<string | null>;
  saveFirstName(name: string): Promise<void>;
  wipeStoredSession(): Promise<void>;
};

export type AuthSession = {
  getAccessToken(): string | null;
  setAccessToken(token: string | null): void;
  clearSession(): void;
};

export type AuthStoreDeps = {
  authApi: AuthApi;
  storage: AuthStorage;
  session: AuthSession;
  /**
   * Runs at sign-out with a working access token, before the session is revoked (M2 #398 Phase 3:
   * the phone takes its push token back). Its failure never stops the sign-out.
   */
  beforeSignOut?: (accessToken: string) => Promise<void>;
};

export const SESSION_ENDED_NOTICE = "Your session has ended. Sign in again.";

const isRefused = (error: unknown) =>
  error instanceof ApiError && (error.status === 401 || error.status === 403);

export function createAuthStore({ authApi, storage, session, beforeSignOut }: AuthStoreDeps) {
  let state: AuthState = { status: "loading", firstName: null, notice: null };
  const listeners = new Set<() => void>();
  let refreshing: Promise<boolean> | null = null;

  function set(next: Partial<AuthState>) {
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  }

  /** Forget this person on the phone. The server session is revoked first where we can. */
  async function wipe(notice: string | null) {
    session.clearSession();
    await storage.wipeStoredSession();
    set({ status: "signedOut", firstName: null, notice });
  }

  async function doRefresh(): Promise<boolean> {
    const refreshToken = await storage.readRefreshToken();
    if (!refreshToken) {
      if (state.status !== "signedOut") await wipe(SESSION_ENDED_NOTICE);
      return false;
    }
    try {
      const tokens = await authApi.refresh(refreshToken);
      // Each refresh rotates the token, and the old one is dead from now on, so save first.
      await storage.saveRefreshToken(tokens.refreshToken);
      session.setAccessToken(tokens.accessToken);
      return true;
    } catch (error) {
      if (isRefused(error)) {
        const message = error instanceof ApiError ? error.message : SESSION_ENDED_NOTICE;
        await wipe(message || SESSION_ENDED_NOTICE);
      }
      // Offline or a server error: keep everything and let the next call try again.
      return false;
    }
  }

  return {
    getState: () => state,

    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    /** At launch: a phone with a refresh token opens on the lock, never straight into the app. */
    async start(): Promise<void> {
      const [refreshToken, lockOn, firstName] = await Promise.all([
        storage.readRefreshToken(),
        storage.readPhoneLockOn(),
        storage.readFirstName(),
      ]);
      if (!refreshToken) {
        set({ status: "signedOut", firstName: null });
        return;
      }
      set({ status: lockOn ? "locked" : "needsLockSetup", firstName });
    },

    async signIn(email: string, password: string): Promise<void> {
      const tokens = await authApi.login(email, password);
      const firstName = firstNameOf(tokens.user.fullName);
      await storage.saveRefreshToken(tokens.refreshToken);
      await storage.savePhoneLockOn(false);
      await storage.saveFirstName(firstName);
      session.setAccessToken(tokens.accessToken);
      set({ status: "needsLockSetup", firstName, notice: null });
    },

    /** After the phone's own check passed on the "Lock the app with your phone" sheet. */
    async turnOnPhoneLock(): Promise<void> {
      await storage.savePhoneLockOn(true);
      set({ status: "unlocked" });
    },

    /** After the phone's own check passed on the unlock screen. Tokens refresh on first use. */
    unlock(): void {
      if (state.status === "locked") set({ status: "unlocked" });
    },

    /** Back from the background for long enough, or the person locked it. */
    lock(): void {
      if (state.status === "unlocked") set({ status: "locked" });
    },

    /**
     * A new access token from the refresh token. One refresh at a time: the API treats a refresh
     * token used twice as stolen and signs every device in its family out.
     */
    refreshAccessToken(): Promise<boolean> {
      if (!refreshing) {
        refreshing = doRefresh().finally(() => {
          refreshing = null;
        });
      }
      return refreshing;
    },

    /** The session ended on the server (a 401 that refreshing didn't fix). */
    async sessionEnded(): Promise<void> {
      if (state.status !== "signedOut") await wipe(SESSION_ENDED_NOTICE);
    },

    /**
     * Revoke this phone's session on the server, then wipe both tokens from the phone. The wipe
     * happens even when the phone is offline, so signing out always works; the server session
     * then ends on its own, or from the web's sessions page.
     */
    async signOut(): Promise<void> {
      if (refreshing) await refreshing;
      const refreshToken = await storage.readRefreshToken();
      if (refreshToken) {
        try {
          let accessToken = session.getAccessToken();
          let revokeWith = refreshToken;
          if (!accessToken) {
            const tokens = await authApi.refresh(refreshToken);
            accessToken = tokens.accessToken;
            revokeWith = tokens.refreshToken;
          }
          if (beforeSignOut) await beforeSignOut(accessToken).catch(() => {});
          try {
            await authApi.logout(accessToken, revokeWith);
          } catch (error) {
            if (!(error instanceof ApiError) || error.status !== 401) throw error;
            const tokens = await authApi.refresh(revokeWith);
            await authApi.logout(tokens.accessToken, tokens.refreshToken);
          }
        } catch {
          // Offline or already ended: the local wipe below still signs this phone out.
        }
      }
      await wipe(null);
    },

    /**
     * Phone phase 2: the server session this phone is signed in as (`session-id.ts`), for the
     * profile page's session list. Waits for a refresh on its way, which rotates the session.
     */
    async currentSessionId(): Promise<string | null> {
      if (refreshing) await refreshing.catch(() => false);
      const refreshToken = await storage.readRefreshToken();
      return refreshToken ? sessionIdOfRefreshToken(refreshToken) : null;
    },

    clearNotice(): void {
      if (state.notice) set({ notice: null });
    },
  };
}

export type AuthStore = ReturnType<typeof createAuthStore>;

/** True when the error means the phone couldn't reach the API at all. */
export function isOfflineError(error: unknown): boolean {
  return error instanceof ApiError && error.status === NETWORK_ERROR_STATUS;
}
