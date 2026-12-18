import * as SecureStore from "expo-secure-store";

/**
 * What the app keeps on the phone between launches, all in the Android Keystore backed secure
 * store, readable only on this device and never backed up:
 * - the refresh token, the one credential (M2 #398: the access token stays in memory only);
 * - whether the phone lock was turned on after the last sign-in;
 * - the first name for "Welcome back" on the unlock screen;
 * - the branch scope last picked;
 * - the key the offline copy is encrypted with (phone app review, Phase 1).
 * Signing out deletes all five. Without the key, an offline copy left behind can't be read.
 */
const KEYS = {
  refreshToken: "pharmaceylon.refreshToken",
  phoneLock: "pharmaceylon.phoneLock",
  firstName: "pharmaceylon.firstName",
  branchScope: "pharmaceylon.branchScope",
  offlineKey: "pharmaceylon.offlineKey",
} as const;

/**
 * Settings that belong to the phone, not to whoever is signed in (Phase 1): how long the app may
 * sit in the background before it locks, and whether it hides in recent apps. Sign-out keeps
 * them, as a phone's own settings would.
 */
const DEVICE_KEYS = {
  lockAfter: "pharmaceylon.lockAfterMinutes",
  hideInRecents: "pharmaceylon.hideInRecents",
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

/** The offline copy's key as hex, or null before the first copy is written. */
export async function readOfflineKey(): Promise<string | null> {
  return read(KEYS.offlineKey);
}

export async function saveOfflineKey(hex: string): Promise<void> {
  await write(KEYS.offlineKey, hex);
}

export async function deleteOfflineKey(): Promise<void> {
  await remove(KEYS.offlineKey);
}

/** Minutes in the background before the app locks, or null when never chosen. */
export async function readLockAfterMinutes(): Promise<number | null> {
  const value = Number(await read(DEVICE_KEYS.lockAfter));
  return Number.isFinite(value) && value > 0 ? value : null;
}

export async function saveLockAfterMinutes(minutes: number): Promise<void> {
  await write(DEVICE_KEYS.lockAfter, String(minutes));
}

/** "on", "off", or null when never chosen (the app's default then applies). */
export async function readHideInRecents(): Promise<boolean | null> {
  const value = await read(DEVICE_KEYS.hideInRecents);
  return value === "on" ? true : value === "off" ? false : null;
}

export async function saveHideInRecents(on: boolean): Promise<void> {
  await write(DEVICE_KEYS.hideInRecents, on ? "on" : "off");
}

/** Sign-out: nothing of this person stays on the phone. */
export async function wipeStoredSession(): Promise<void> {
  await Promise.all(Object.values(KEYS).map(remove));
}
