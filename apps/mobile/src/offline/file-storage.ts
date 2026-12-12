import { File, Paths } from "expo-file-system";
import type { CacheStorage } from "./cache";

/**
 * The offline copy's file, in the app's own document folder: other apps can't read it, Android
 * doesn't clear it to free space, and it goes when the app is uninstalled.
 */
const CACHE_FILE_NAME = "offline-copy.json";

function cacheFile(): File {
  return new File(Paths.document, CACHE_FILE_NAME);
}

export const fileCacheStorage: CacheStorage = {
  async read() {
    const file = cacheFile();
    return file.exists ? file.text() : null;
  },
  async write(text) {
    const file = cacheFile();
    if (!file.exists) file.create();
    await file.write(text);
  },
  async remove() {
    const file = cacheFile();
    if (file.exists) file.delete();
  },
};
