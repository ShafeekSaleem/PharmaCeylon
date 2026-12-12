import * as SecureStore from "expo-secure-store";

/**
 * What the app keeps on the phone between launches, all in the Android Keystore backed secure
 * store, readable only on this device and never backed up:
 * - the refresh token, the one credential (M2 #398: the access token stays in memory only);
 * - whether the phone lock was turned on after the last sign-in;
 * - the first name for "Welcome back" on the unlock screen;
 * - the branch scope last picked.
 * Signing out deletes all four.
 */
const KEYS = {
  refreshToken: "pharmaceylon.refreshToken",
  phoneLock: "pharmaceylon.phoneLock",
  firstName: "pharmaceylon.firstName",
  branchScope: "pharmaceylon.branchScope",
} as const;

const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

const read = (key: string) => SecureStore.getItemAsync(key, OPTIONS);
const write = (key: string, value: string) => SecureStore.setItemAsync(key, value, OPTIONS);
const remove = (key: string) => SecureStore.deleteItemAsync(key, OPTIONS);

export async function saveRefreshToken(token: string): Promise<void> {
  await write(KEYS.refreshToken, token);
}

export async function readRefreshToken(): Promise<string | null> {
  return read(KEYS.refreshToken);
}

export async function deleteRefreshToken(): Promise<void> {
  await remove(KEYS.refreshToken);
}

export async function readPhoneLockOn(): Promise<boolean> {
  return (await read(KEYS.phoneLock)) === "on";
}

export async function savePhoneLockOn(on: boolean): Promise<void> {
  if (on) await write(KEYS.phoneLock, "on");
  else await remove(KEYS.phoneLock);
}

export async function readFirstName(): Promise<string | null> {
  return read(KEYS.firstName);
}

export async function saveFirstName(name: string): Promise<void> {
  await write(KEYS.firstName, name);
}

export async function readBranchScope(): Promise<string | null> {
  return read(KEYS.branchScope);
}

export async function saveBranchScope(scope: string): Promise<void> {
  await write(KEYS.branchScope, scope);
}

/** Sign-out: nothing of this person stays on the phone. */
export async function wipeStoredSession(): Promise<void> {
  await Promise.all(Object.values(KEYS).map(remove));
}
