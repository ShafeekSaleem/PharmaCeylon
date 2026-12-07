import type { CatalogProduct } from "../../shared/ipc-contract";

/**
 * UI1 #205, "Sell — empty sale": what the Sell page offers before the first item goes on.
 * Pure helpers, so the page and its tests agree.
 */

/** Where this computer keeps the products it sold last, newest first. */
export const RECENT_SOLD_KEY = "pos.sell.recent-sold";

/** How many recently sold products the empty search shows. */
export const RECENT_SOLD_MAX = 8;

/**
 * A shift open this long is past any pharmacy's normal day. The counter doesn't hold the branch's
 * trading hours, so it uses one figure for every branch: half a day, plus an hour's grace.
 */
export const LONG_SHIFT_HOURS = 13;

/** Puts a sale's products at the front of the list, keeping each once and the newest first. */
export function rememberSold(
  previous: readonly string[],
  soldIds: readonly string[],
  max = RECENT_SOLD_MAX,
): string[] {
  const front = [...new Set(soldIds)];
  return [...front, ...previous.filter((id) => !front.includes(id))].slice(
    0,
    max,
  );
}

/** The remembered products that are still on the catalog, in the remembered order. */
export function recentProducts(
  catalog: readonly CatalogProduct[],
  ids: readonly string[],
): CatalogProduct[] {
  const byId = new Map(catalog.map((p) => [p.productId, p]));
  return ids.flatMap((id) => {
    const product = byId.get(id);
    return product ? [product] : [];
  });
}

export function readRecentSold(storage: Pick<Storage, "getItem"> | null) {
  try {
    const raw = storage?.getItem(RECENT_SOLD_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string")
      : [];
  } catch {
    return [];
  }
}

export function writeRecentSold(
  storage: Pick<Storage, "setItem"> | null,
  ids: readonly string[],
) {
  try {
    storage?.setItem(RECENT_SOLD_KEY, JSON.stringify(ids));
  } catch {
    // Kept for this run only.
  }
}

/** Whole hours the shift has been open, when that's longer than a normal day; otherwise null. */
export function longOpenShiftHours(
  openedAt: string,
  now: Date,
  limitHours = LONG_SHIFT_HOURS,
): number | null {
  const opened = Date.parse(openedAt);
  if (!Number.isFinite(opened)) return null;
  const hours = Math.floor((now.getTime() - opened) / 3_600_000);
  return hours >= limitHours ? hours : null;
}

/** "13 hours", "1 day 2 hours", "3 days". */
export function durationText(hours: number): string {
  const days = Math.floor(hours / 24);
  const rest = hours % 24;
  const part = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;
  if (days === 0) return part(rest, "hour");
  return rest === 0
    ? part(days, "day")
    : `${part(days, "day")} ${part(rest, "hour")}`;
}
