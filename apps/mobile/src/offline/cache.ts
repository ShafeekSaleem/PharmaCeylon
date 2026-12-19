import {
  dehydrate,
  type DehydratedState,
  hydrate,
  type Query,
  type QueryClient,
} from "@tanstack/react-query";
import { isKeptStockKey } from "../stock/kept";

/**
 * The read-only copy kept on the phone (M2 #398 Phase 2). What the Today, Daily work and Alerts
 * tabs last loaded is written to the app's private storage, so with no connection the tabs still
 * show it, with the time it was loaded. Nothing can be changed from the copy: every write still
 * goes to the API.
 *
 * The copy belongs to whoever is signed in. It is read back only when a kept sign-in opens on the
 * unlock screen, and deleted whenever the phone signs out.
 */

/** Where the copy lives; `file-storage.ts` keeps it in a file. Tests pass their own. */
export type CacheStorage = {
  read(): Promise<string | null>;
  write(text: string): Promise<void>;
  remove(): Promise<void>;
};

/** Bump when the shape of what is kept changes, so an old copy is dropped, not misread. */
export const CACHE_VERSION = 1;

/** A copy older than a week is dropped: the phone's sign-in ends after 7 days unused anyway. */
export const CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60_000;

/** Writes are batched: at most one per this long while answers keep arriving. */
export const CACHE_WRITE_DELAY_MS = 2_000;

/** The reads worth keeping. Item history and assignee lists are fetched fresh each time. */
export const PERSISTED_QUERY_ROOTS: ReadonlySet<string> = new Set([
  "me",
  "branches",
  "my-permissions",
  "today",
  // The 7-day chart on Today, so a kept copy opens with the chart in place (Dec 17: without it
  // the card opened without the chart and then grew when the chart arrived).
  "sales-trend",
  "daily-work",
  "notifications",
]);

type CacheFile = { version: number; savedAt: number; state: DehydratedState };

export function shouldPersistQuery(query: Pick<Query, "queryKey" | "state">): boolean {
  const root = query.queryKey[0];
  if (query.state.status !== "success" || typeof root !== "string") return false;
  // Phone plan Phase 3: the Stock list's browsing pages and chip counts, not its searches.
  return PERSISTED_QUERY_ROOTS.has(root) || isKeptStockKey(query.queryKey);
}

export function serializeCache(client: QueryClient, now: number = Date.now()): string {
  const file: CacheFile = {
    version: CACHE_VERSION,
    savedAt: now,
    state: dehydrate(client, { shouldDehydrateQuery: shouldPersistQuery }),
  };
  return JSON.stringify(file);
}

/**
 * Put the kept copy back into the query cache. Returns whether anything was restored. An
 * unreadable, old or out-of-date copy is deleted instead.
 */
export async function restoreCache(
  client: QueryClient,
  storage: CacheStorage,
  now: number = Date.now(),
): Promise<boolean> {
  let text: string | null;
  try {
    text = await storage.read();
  } catch {
    return false;
  }
  if (!text) return false;
  try {
    const file = JSON.parse(text) as Partial<CacheFile>;
    if (
      file.version !== CACHE_VERSION ||
      typeof file.savedAt !== "number" ||
      now - file.savedAt > CACHE_MAX_AGE_MS ||
      !file.state
    ) {
      await storage.remove().catch(() => {});
      return false;
    }
    hydrate(client, file.state);
    return true;
  } catch {
    await storage.remove().catch(() => {});
    return false;
  }
}

/**
 * Keep the copy up to date as answers arrive. Returns a function that stops it; call `flush` on
 * the result to write straight away (when the app goes to the background).
 */
export function startPersisting(
  client: QueryClient,
  storage: CacheStorage,
  delayMs: number = CACHE_WRITE_DELAY_MS,
): { stop(): void; flush(): Promise<void> } {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;

  async function write() {
    timer = null;
    if (stopped) return;
    try {
      await storage.write(serializeCache(client));
    } catch {
      // Out of space or storage unavailable: the app still works, just without the copy.
    }
  }

  const unsubscribe = client.getQueryCache().subscribe((event) => {
    if (stopped || event.type !== "updated" || event.action.type !== "success") return;
    if (!shouldPersistQuery(event.query)) return;
    if (!timer) timer = setTimeout(() => void write(), delayMs);
  });

  return {
    stop() {
      stopped = true;
      unsubscribe();
      if (timer) clearTimeout(timer);
      timer = null;
    },
    async flush() {
      if (timer) clearTimeout(timer);
      await write();
    },
  };
}
