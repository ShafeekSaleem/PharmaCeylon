import type { CacheStorage } from "./cache";
import {
  type CopyCipher,
  encryptedStorage,
  SEALED_PREFIX,
  utf8Decode,
  utf8Encode,
} from "./encryption";

function memoryStorage(initial: string | null = null) {
  let text = initial;
  const storage: CacheStorage & { text(): string | null } = {
    read: async () => text,
    write: async (next) => void (text = next),
    remove: async () => void (text = null),
    text: () => text,
  };
  return storage;
}

/** A stand-in cipher: reverses the bytes, and refuses anything it didn't seal. */
const fakeCipher: CopyCipher = {
  async seal(plain) {
    return "ok:" + Array.from(plain).reverse().join(",");
  },
  async open(sealed) {
    if (!sealed.startsWith("ok:")) throw new Error("bad tag");
    const body = sealed.slice(3);
    return Uint8Array.from(body ? body.split(",").map(Number) : []).reverse();
  },
};

describe("encrypted offline copy (phone app review, Phase 1)", () => {
  it("writes only sealed text and reads the same copy back", async () => {
    const file = memoryStorage();
    const storage = encryptedStorage(file, fakeCipher);
    const copy = JSON.stringify({
      sales: "Rs 12,500",
      note: "Nimal’s branch ✓ 🎉",
    });
    await storage.write(copy);
    expect(file.text()?.startsWith(SEALED_PREFIX)).toBe(true);
    expect(file.text()).not.toContain("12,500");
    await expect(storage.read()).resolves.toBe(copy);
  });

  it("drops an old plain-text copy instead of reading it", async () => {
    const file = memoryStorage('{"version":1}');
    await expect(encryptedStorage(file, fakeCipher).read()).resolves.toBeNull();
    expect(file.text()).toBeNull();
  });

  it("drops a copy it can't open, such as one sealed under a wiped key", async () => {
    const file = memoryStorage(SEALED_PREFIX + "tampered");
    await expect(encryptedStorage(file, fakeCipher).read()).resolves.toBeNull();
    expect(file.text()).toBeNull();
  });

  it("reads nothing when there is no copy", async () => {
    await expect(encryptedStorage(memoryStorage(), fakeCipher).read()).resolves.toBeNull();
  });
});

describe("UTF-8", () => {
  it("matches the standard encoding for every width of character", () => {
    // One, two, three and four bytes.
    expect(Array.from(utf8Encode("a£€𝄞"))).toEqual([
      0x61, 0xc2, 0xa3, 0xe2, 0x82, 0xac, 0xf0, 0x9d, 0x84, 0x9e,
    ]);
    const text = "a£€𝄞 ශ්‍රී லங்கா";
    expect(utf8Decode(utf8Encode(text))).toBe(text);
  });

  it("decodes long text without running out of call arguments", () => {
    const text = "x".repeat(200_000);
    expect(utf8Decode(utf8Encode(text))).toBe(text);
  });

  it("refuses bytes that aren't UTF-8", () => {
    expect(() => utf8Decode(Uint8Array.from([0xff]))).toThrow();
    expect(() => utf8Decode(Uint8Array.from([0xe2, 0x82]))).toThrow();
  });
});
