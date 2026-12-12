import * as SecureStore from "expo-secure-store";
import {
  deleteRefreshToken,
  readBranchScope,
  readFirstName,
  readPhoneLockOn,
  readRefreshToken,
  saveBranchScope,
  saveFirstName,
  savePhoneLockOn,
  saveRefreshToken,
  wipeStoredSession,
} from "./secure-store";
import { clearSession, getAccessToken, getBranchId, setAccessToken, setBranchId } from "./session";

jest.mock("expo-secure-store", () => {
  const values = new Map<string, string>();
  return {
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
    setItemAsync: jest.fn(async (key: string, value: string) => void values.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => values.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void values.delete(key)),
  };
});

describe("refresh token storage", () => {
  it("keeps only the refresh token, on this device only, and deletes it on sign-out", async () => {
    await saveRefreshToken("refresh-1");
    await expect(readRefreshToken()).resolves.toBe("refresh-1");
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
      "pharmaceylon.refreshToken",
      "refresh-1",
      {
        keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      },
    );
    await deleteRefreshToken();
    await expect(readRefreshToken()).resolves.toBeNull();
  });
});

describe("sign-out wipe", () => {
  it("leaves nothing of the person on the phone", async () => {
    await saveRefreshToken("refresh-2");
    await savePhoneLockOn(true);
    await saveFirstName("Nimal");
    await saveBranchScope("branch-1");
    await expect(readPhoneLockOn()).resolves.toBe(true);

    await wipeStoredSession();

    await expect(readRefreshToken()).resolves.toBeNull();
    await expect(readPhoneLockOn()).resolves.toBe(false);
    await expect(readFirstName()).resolves.toBeNull();
    await expect(readBranchScope()).resolves.toBeNull();
  });
});

describe("in-memory session", () => {
  it("holds the access token and branch in memory and clears both", () => {
    setAccessToken("access-1");
    setBranchId("branch-1");
    expect(getAccessToken()).toBe("access-1");
    expect(getBranchId()).toBe("branch-1");
    clearSession();
    expect(getAccessToken()).toBeNull();
    expect(getBranchId()).toBeNull();
  });
});
