import { fileCacheStorage } from "./file-storage";

describe("offline copy file (M2 #398 Phase 2)", () => {
  it("writes, reads back and deletes the copy", async () => {
    await fileCacheStorage.remove();
    await expect(fileCacheStorage.read()).resolves.toBeNull();
    await fileCacheStorage.write('{"a":1}');
    await fileCacheStorage.write('{"a":2}');
    await expect(fileCacheStorage.read()).resolves.toBe('{"a":2}');
    await fileCacheStorage.remove();
    await expect(fileCacheStorage.read()).resolves.toBeNull();
  });
});
