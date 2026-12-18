import type { CacheStorage } from "./cache";

/**
 * The offline copy, encrypted (phone app review, Phase 1, issue 9).
 *
 * The copy holds today's sales, tasks and alerts. It sits in the app's private folder, which
 * other apps can't read, but on a rooted phone, or a phone copied with a forensic tool, it was
 * plain text. Now it is sealed with AES-256-GCM under a key kept in the phone's secure store
 * (Android Keystore backed), so the file alone gives nothing away. Signing out deletes the key,
 * which also makes any copy left behind unreadable.
 *
 * A copy that can't be opened (an old plain-text one, a key that was wiped, a damaged file) is
 * deleted and treated as no copy: the tabs then load from the server as on a first launch.
 */

/** Marks an encrypted copy, so an old plain-text one is recognised and dropped. */
export const SEALED_PREFIX = "pc-sealed-1:";

/** What sealing needs: the real one uses expo-crypto (`offline-cipher.ts`), tests a fake. */
export type CopyCipher = {
  /** Seals UTF-8 bytes, creating the key on first use; returns base64. */
  seal(plain: Uint8Array): Promise<string>;
  /** Opens what `seal` returned; throws when it can't (no key, wrong key, damaged). */
  open(sealed: string): Promise<Uint8Array>;
};

export function encryptedStorage(inner: CacheStorage, cipher: CopyCipher): CacheStorage {
  return {
    async read() {
      const text = await inner.read();
      if (!text) return null;
      if (!text.startsWith(SEALED_PREFIX)) {
        await inner.remove().catch(() => {});
        return null;
      }
      try {
        return utf8Decode(await cipher.open(text.slice(SEALED_PREFIX.length)));
      } catch {
        await inner.remove().catch(() => {});
        return null;
      }
    },
    async write(text) {
      await inner.write(SEALED_PREFIX + (await cipher.seal(utf8Encode(text))));
    },
    remove() {
      return inner.remove();
    },
  };
}

/** UTF-8, written out so it doesn't depend on the JS engine's TextEncoder. */
export function utf8Encode(text: string): Uint8Array {
  const out: number[] = [];
  for (const char of text) {
    let code = char.codePointAt(0) ?? 0;
    // A lone surrogate can't be encoded; it becomes U+FFFD, as TextEncoder does.
    if (code >= 0xd800 && code <= 0xdfff) code = 0xfffd;
    if (code < 0x80) out.push(code);
    else if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 63));
    else if (code < 0x10000) {
      out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
    } else {
      out.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 63),
        0x80 | ((code >> 6) & 63),
        0x80 | (code & 63),
      );
    }
  }
  return Uint8Array.from(out);
}

export function utf8Decode(bytes: Uint8Array): string {
  let text = "";
  let chunk: number[] = [];
  const flush = () => {
    text += String.fromCodePoint(...chunk);
    chunk = [];
  };
  for (let i = 0; i < bytes.length; ) {
    const first = bytes[i];
    const size = first < 0x80 ? 1 : first >= 0xf0 ? 4 : first >= 0xe0 ? 3 : first >= 0xc0 ? 2 : 0;
    if (size === 0 || i + size > bytes.length) throw new Error("Not UTF-8");
    let code = size === 1 ? first : first & (0xff >> (size + 1));
    for (let k = 1; k < size; k++) {
      const next = bytes[i + k];
      if ((next & 0xc0) !== 0x80) throw new Error("Not UTF-8");
      code = (code << 6) | (next & 63);
    }
    chunk.push(code);
    if (chunk.length >= 4096) flush();
    i += size;
  }
  flush();
  return text;
}
