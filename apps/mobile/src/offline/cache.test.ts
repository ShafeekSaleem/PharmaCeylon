import { QueryClient } from "@tanstack/react-query";
import {
  CACHE_MAX_AGE_MS,
  CACHE_VERSION,
  type CacheStorage,
  restoreCache,
  serializeCache,
  shouldPersistQuery,
  startPersisting,
} from "./cache";

/** No garbage-collection timers, so jest can exit when the tests end. */
const newClient = () => new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });

function memoryStorage(initial: string | null = null) {
  let text = initial;
  const storage: CacheStorage & { text(): string | null; writes: number } = {
    writes: 0,
    text: () => text,
    read: async () => text,
    write: async (next) => {
      storage.writes += 1;
      text = next;
    },
    remove: async () => {
      text = null;
    },
  };
  return storage;
}

describe("offline copy (M2 #398 Phase 2)", () => {
  afterEach(() => jest.useRealTimers());

  it("keeps the tabs' reads and leaves out history and assignee lists", () => {
    const client = newClient();
    client.setQueryData(["today", "branch", "b1"], { sales: { total: 1, count: 1 } });
    client.setQueryData(["daily-work", "b1", "all"], { items: [] });
    client.setQueryData(["notifications", "list", "all", "all"], { items: [] });
    client.setQueryData(["sales-trend", "b1"], []);
    client.setQueryData(["work-history", "b1", "po:1"], []);
    client.setQueryData(["work-assignees", "b1", "po:1"], []);
    const kept = JSON.parse(serializeCache(client));
    expect(kept.version).toBe(CACHE_VERSION);
    expect(kept.state.queries.map((q: { queryKey: unknown[] }) => q.queryKey[0]).sort()).toEqual([
      "daily-work",
      "notifications",
      "sales-trend",
      "today",
    ]);
  });

  it("keeps the Stock list's first pages and counts, not its searches (phone plan Phase 3)", () => {
    const client = newClient();
    client.setQueryData(["stock", "list", "b1", "all", "", 0], { items: [] });
    client.setQueryData(["stock", "list", "b1", "all", "", 7], { items: [] });
    client.setQueryData(["stock", "list", "b1", "all", "panadol", 0], { items: [] });
    client.setQueryData(["stock", "counts", "b1"], { all: 1 });
    client.setQueryData(["stock", "product", "b1", "p1"], { batches: [] });
    const kept = JSON.parse(serializeCache(client, 5_000));
    expect(kept.state.queries.map((q: { queryKey: unknown[] }) => q.queryKey)).toEqual(
      expect.arrayContaining([
        ["stock", "list", "b1", "all", "", 0],
        ["stock", "counts", "b1"],
      ]),
    );
    expect(kept.state.queries).toHaveLength(2);
  });

  it("only keeps answers that loaded", () => {
    const client = newClient();
    client.setQueryData(["today", "branch", "b1"], { ok: true });
    const query = client.getQueryCache().find({ queryKey: ["today", "branch", "b1"] })!;
    expect(shouldPersistQuery(query)).toBe(true);
    expect(
      shouldPersistQuery({ queryKey: ["today"], state: { ...query.state, status: "error" } }),
    ).toBe(false);
  });

  it("puts the copy back with the time it was loaded", async () => {
    const source = newClient();
    source.setQueryData(["daily-work", "b1", "all"], { items: ["x"] }, { updatedAt: 1_000 });
    const storage = memoryStorage(serializeCache(source, 5_000));

    const client = newClient();
    await expect(restoreCache(client, storage, 6_000)).resolves.toBe(true);
    expect(client.getQueryData(["daily-work", "b1", "all"])).toEqual({ items: ["x"] });
    expect(client.getQueryState(["daily-work", "b1", "all"])?.dataUpdatedAt).toBe(1_000);
  });

  it("drops a copy that is too old, from another version, or unreadable", async () => {
    const source = newClient();
    source.setQueryData(["today", "branch", "b1"], { ok: true });

    const old = memoryStorage(serializeCache(source, 0));
    await expect(restoreCache(newClient(), old, CACHE_MAX_AGE_MS + 1)).resolves.toBe(false);
    expect(old.text()).toBeNull();

    const other = memoryStorage(JSON.stringify({ version: 999, savedAt: 0, state: {} }));
    await expect(restoreCache(newClient(), other, 1)).resolves.toBe(false);
    expect(other.text()).toBeNull();

    const broken = memoryStorage("{not json");
    await expect(restoreCache(newClient(), broken)).resolves.toBe(false);
    expect(broken.text()).toBeNull();

    await expect(restoreCache(newClient(), memoryStorage(null))).resolves.toBe(false);
  });

  it("writes once for a burst of answers, and stops when asked", async () => {
    jest.useFakeTimers();
    const client = newClient();
    const storage = memoryStorage();
    const persisting = startPersisting(client, storage, 2_000);

    await client.fetchQuery({ queryKey: ["today", "branch", "b1"], queryFn: async () => 1 });
    await client.fetchQuery({ queryKey: ["daily-work", "b1", "all"], queryFn: async () => 2 });
    await client.fetchQuery({ queryKey: ["work-history", "b1", "x"], queryFn: async () => 3 });
    expect(storage.writes).toBe(0);
    await jest.advanceTimersByTimeAsync(2_000);
    expect(storage.writes).toBe(1);
    const kept = JSON.parse(storage.text()!);
    expect(kept.state.queries).toHaveLength(2);

    persisting.stop();
    await client.fetchQuery({ queryKey: ["today", "branch", "b2"], queryFn: async () => 4 });
    await jest.advanceTimersByTimeAsync(5_000);
    expect(storage.writes).toBe(1);
  });

  it("writes straight away on flush, when the app goes to the background", async () => {
    const client = newClient();
    const storage = memoryStorage();
    const persisting = startPersisting(client, storage, 60_000);
    client.setQueryData(["today", "branch", "b1"], { ok: true });
    await persisting.flush();
    expect(storage.writes).toBe(1);
    persisting.stop();
  });
});
