import { ApiError } from "@pharmaceylon/shared";
import type { AuthApi, AuthTokens } from "./auth-api";
import { createAuthStore, SESSION_ENDED_NOTICE } from "./auth-store";

function tokens(n: number, fullName = "Nimal Perera"): AuthTokens {
  return {
    user: {
      id: "u1",
      tenantId: "t1",
      email: "nimal@example.com",
      fullName,
      avatarUrl: null,
      roles: ["manager"],
      branchRoles: [{ branchId: "b1", role: "manager" }],
    },
    accessToken: `access-${n}`,
    refreshToken: `refresh-${n}`,
    accessTtlSeconds: 900,
    refreshTtlSeconds: 604800,
  };
}

function setup(
  stored: { refreshToken?: string; lockOn?: boolean; firstName?: string } = {},
  beforeSignOut?: (accessToken: string) => Promise<void>,
) {
  const store = {
    refreshToken: stored.refreshToken ?? null,
    lockOn: stored.lockOn ?? false,
    firstName: stored.firstName ?? null,
  } as { refreshToken: string | null; lockOn: boolean; firstName: string | null };
  const storage = {
    readRefreshToken: jest.fn(async () => store.refreshToken),
    saveRefreshToken: jest.fn(async (token: string) => void (store.refreshToken = token)),
    readPhoneLockOn: jest.fn(async () => store.lockOn),
    savePhoneLockOn: jest.fn(async (on: boolean) => void (store.lockOn = on)),
    readFirstName: jest.fn(async () => store.firstName),
    saveFirstName: jest.fn(async (name: string) => void (store.firstName = name)),
    wipeStoredSession: jest.fn(async () => {
      store.refreshToken = null;
      store.lockOn = false;
      store.firstName = null;
    }),
  };
  let accessToken: string | null = null;
  const session = {
    getAccessToken: () => accessToken,
    setAccessToken: jest.fn((token: string | null) => void (accessToken = token)),
    clearSession: jest.fn(() => void (accessToken = null)),
  };
  const authApi = {
    login: jest.fn(),
    refresh: jest.fn(),
    logout: jest.fn(async () => undefined),
  } as unknown as jest.Mocked<AuthApi>;
  const auth = createAuthStore({ authApi, storage, session, beforeSignOut });
  return { auth, authApi, storage, session, store, getAccess: () => accessToken };
}

describe("auth store (M2 #398 Phase 1)", () => {
  it("opens signed out with nothing on the phone", async () => {
    const { auth } = setup();
    expect(auth.getState().status).toBe("loading");
    await auth.start();
    expect(auth.getState().status).toBe("signedOut");
  });

  it("opens on the lock, never straight into the app, when a sign-in is kept", async () => {
    const { auth } = setup({ refreshToken: "refresh-0", lockOn: true, firstName: "Nimal" });
    await auth.start();
    expect(auth.getState()).toMatchObject({ status: "locked", firstName: "Nimal" });
  });

  it("asks to turn the phone lock on when a sign-in is kept without it", async () => {
    const { auth } = setup({ refreshToken: "refresh-0", lockOn: false });
    await auth.start();
    expect(auth.getState().status).toBe("needsLockSetup");
  });

  it("signs in, keeps only the refresh token on the phone, then asks for the phone lock", async () => {
    const { auth, authApi, store, getAccess } = setup();
    authApi.login.mockResolvedValue(tokens(1));
    await auth.start();
    await auth.signIn("nimal@example.com", "pw");
    expect(store).toEqual({ refreshToken: "refresh-1", lockOn: false, firstName: "Nimal" });
    expect(getAccess()).toBe("access-1");
    expect(auth.getState().status).toBe("needsLockSetup");

    await auth.turnOnPhoneLock();
    expect(store.lockOn).toBe(true);
    expect(auth.getState().status).toBe("unlocked");
  });

  it("leaves the person signed out when the login is refused", async () => {
    const { auth, authApi, store } = setup();
    authApi.login.mockRejectedValue(new ApiError("Wrong email or password.", 401, null));
    await auth.start();
    await expect(auth.signIn("nimal@example.com", "bad")).rejects.toThrow("Wrong email");
    expect(store.refreshToken).toBeNull();
    expect(auth.getState().status).toBe("signedOut");
  });

  it("locks only an open app, and unlocks only a locked one", async () => {
    const { auth } = setup({ refreshToken: "refresh-0", lockOn: true });
    await auth.start();
    auth.unlock();
    expect(auth.getState().status).toBe("unlocked");
    auth.lock();
    expect(auth.getState().status).toBe("locked");
  });

  it("runs one refresh at a time and saves the rotated token", async () => {
    const { auth, authApi, store, getAccess } = setup({ refreshToken: "refresh-0", lockOn: true });
    let resolve!: (value: AuthTokens) => void;
    authApi.refresh.mockReturnValue(new Promise((r) => (resolve = r)));
    await auth.start();
    const first = auth.refreshAccessToken();
    const second = auth.refreshAccessToken();
    await Promise.resolve();
    resolve(tokens(1));
    await expect(Promise.all([first, second])).resolves.toEqual([true, true]);
    expect(authApi.refresh).toHaveBeenCalledTimes(1);
    expect(authApi.refresh).toHaveBeenCalledWith("refresh-0");
    expect(store.refreshToken).toBe("refresh-1");
    expect(getAccess()).toBe("access-1");
  });

  it("signs the phone out with the server's words when the refresh is refused", async () => {
    const { auth, authApi, store } = setup({ refreshToken: "refresh-0", lockOn: true });
    authApi.refresh.mockRejectedValue(
      new ApiError("The PharmaCeylon phone app is for owners and managers.", 401, null),
    );
    await auth.start();
    auth.unlock();
    await expect(auth.refreshAccessToken()).resolves.toBe(false);
    expect(store.refreshToken).toBeNull();
    expect(auth.getState()).toMatchObject({
      status: "signedOut",
      notice: "The PharmaCeylon phone app is for owners and managers.",
    });
  });

  it("keeps the sign-in when the phone is offline", async () => {
    const { auth, authApi, store } = setup({ refreshToken: "refresh-0", lockOn: true });
    authApi.refresh.mockRejectedValue(new ApiError("Can't reach the server.", 0, null));
    await auth.start();
    auth.unlock();
    await expect(auth.refreshAccessToken()).resolves.toBe(false);
    expect(store.refreshToken).toBe("refresh-0");
    expect(auth.getState().status).toBe("unlocked");
  });

  it("signs out when the session ended on the server", async () => {
    const { auth } = setup({ refreshToken: "refresh-0", lockOn: true });
    await auth.start();
    auth.unlock();
    await auth.sessionEnded();
    expect(auth.getState()).toMatchObject({ status: "signedOut", notice: SESSION_ENDED_NOTICE });
  });

  it("revokes the session on the server and wipes the phone on sign-out", async () => {
    const { auth, authApi, store, session } = setup();
    authApi.login.mockResolvedValue(tokens(1));
    await auth.start();
    await auth.signIn("nimal@example.com", "pw");
    await auth.signOut();
    expect(authApi.logout).toHaveBeenCalledWith("access-1", "refresh-1");
    expect(store).toEqual({ refreshToken: null, lockOn: false, firstName: null });
    expect(session.clearSession).toHaveBeenCalled();
    expect(auth.getState()).toMatchObject({ status: "signedOut", firstName: null, notice: null });
  });

  it("gets a fresh access token to revoke with after a restart", async () => {
    const { auth, authApi } = setup({ refreshToken: "refresh-0", lockOn: true });
    authApi.refresh.mockResolvedValue(tokens(1));
    await auth.start();
    await auth.signOut();
    expect(authApi.logout).toHaveBeenCalledWith("access-1", "refresh-1");
  });

  it("still wipes the phone when sign-out can't reach the server", async () => {
    const { auth, authApi, store } = setup();
    authApi.login.mockResolvedValue(tokens(1));
    authApi.logout.mockRejectedValue(new ApiError("Can't reach the server.", 0, null));
    await auth.start();
    await auth.signIn("nimal@example.com", "pw");
    await auth.signOut();
    expect(store.refreshToken).toBeNull();
    expect(auth.getState().status).toBe("signedOut");
  });

  it("takes the push token back before the session is revoked, and a failure there never blocks sign-out", async () => {
    const order: string[] = [];
    const beforeSignOut = jest.fn(async (token: string) => {
      order.push(`forget ${token}`);
      throw new Error("offline");
    });
    const { auth, authApi } = setup({}, beforeSignOut);
    authApi.login.mockResolvedValue(tokens(1));
    authApi.logout.mockImplementation(async () => void order.push("logout"));
    await auth.start();
    await auth.signIn("nimal@example.com", "pw");
    await auth.signOut();
    expect(order).toEqual(["forget access-1", "logout"]);
    expect(auth.getState().status).toBe("signedOut");
  });
});
