import * as SecureStore from "expo-secure-store";

/**
 * The refresh token is the one credential kept on the phone. It lives in the Android Keystore
 * backed secure store, readable only on this device and never backed up. Signing out deletes it.
 */
const REFRESH_TOKEN_KEY = "pharmaceylon.refreshToken";

const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

export async function saveRefreshToken(token: string): Promise<void> {
  await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, token, OPTIONS);
}

export async function readRefreshToken(): Promise<string | null> {
  return SecureStore.getItemAsync(REFRESH_TOKEN_KEY, OPTIONS);
}

export async function deleteRefreshToken(): Promise<void> {
  await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY, OPTIONS);
}
