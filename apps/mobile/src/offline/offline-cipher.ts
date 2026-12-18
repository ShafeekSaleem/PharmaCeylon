import {
  AESEncryptionKey,
  AESKeySize,
  AESSealedData,
  aesDecryptAsync,
  aesEncryptAsync,
} from "expo-crypto";
import { readOfflineKey, saveOfflineKey } from "../auth/secure-store";
import { type CopyCipher, encryptedStorage } from "./encryption";
import { fileCacheStorage } from "./file-storage";

/**
 * AES-256-GCM for the offline copy (Phase 1), with expo-crypto's native AES. The key is made on
 * the phone the first time a copy is written and kept only in the secure store; a fresh 12-byte
 * nonce is drawn for every write, and GCM's tag means a changed file is refused, not misread.
 */
let cached: Promise<AESEncryptionKey> | null = null;

async function loadKey(create: boolean): Promise<AESEncryptionKey> {
  const hex = await readOfflineKey();
  if (hex) return AESEncryptionKey.import(hex, "hex");
  if (!create) throw new Error("No key for the offline copy");
  const key = await AESEncryptionKey.generate(AESKeySize.AES256);
  await saveOfflineKey(await key.encoded("hex"));
  return key;
}

function key(create: boolean): Promise<AESEncryptionKey> {
  cached ??= loadKey(create).catch((error: unknown) => {
    cached = null;
    throw error;
  });
  return cached;
}

/** After sign-out the stored key is gone; the next copy gets a new one. */
export function forgetOfflineKey(): void {
  cached = null;
}

export const offlineCipher: CopyCipher = {
  async seal(plain) {
    const sealed = await aesEncryptAsync(plain, await key(true));
    return sealed.combined("base64");
  },
  async open(sealed) {
    const data = AESSealedData.fromCombined(sealed);
    return aesDecryptAsync(data, await key(false), { output: "bytes" });
  },
};

/** The offline copy as the app keeps it: sealed, in the app's own file. */
export const offlineCopyStorage = encryptedStorage(fileCacheStorage, offlineCipher);
