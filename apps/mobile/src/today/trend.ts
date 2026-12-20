import { ApiError } from "@pharmaceylon/shared";
import { queryOptions } from "@tanstack/react-query";
import { type ApiClient } from "../api/client";
import { localDateWords } from "../i18n/dates";
import { t } from "../i18n/words";
import { todayWords as words } from "./today.words";

/**
 * The 7-day sales chart at the top of Today, from the same read as the web's Sales trend card
 * (`GET /analytics/sales-pulse?days=7&compare=previous`, which needs `analytics.view`). Each
 * branch is read on its own and the days are added up, as the web does for several branches.
 */

/** Days the chart shows, today last. */
export const TREND_DAYS = 7;

/** The chart reads again this often while Today is on screen; pulling down reads it at once. */
export const TREND_REFRESH_MS = 5 * 60_000;

/** One day: its date ("2026-12-14"), its sales, and the same weekday a week before. */
export type TrendPoint = { date: string; value: number; previous: number | null };

type SalesPulse = {
  salesTrend?: { date?: string; value: number }[];
  salesTrend7d?: { date?: string; value: number }[];
  previousSalesTrend?: { date: string; value: number }[];
};

/**
 * One branch's last 7 days. `null` when this person may not see sales trends there, so the chart
 * is left out instead of showing an error.
 */
export async function fetchBranchTrend(
  client: ApiClient,
  branchId: string,
  signal?: AbortSignal,
): Promise<TrendPoint[] | null> {
  try {
    const pulse = await client.get<SalesPulse>("/analytics/sales-pulse", {
      branchId,
      query: { days: TREND_DAYS, compare: "previous", branchId },
      signal,
    });
    return trendFromPulse(pulse);
  } catch (error) {
    if (error instanceof ApiError && (error.status === 403 || error.status === 404)) return null;
    throw error;
  }
}

export function salesTrendQuery(client: ApiClient, branchId: string) {
  return queryOptions<TrendPoint[] | null>({
    queryKey: ["sales-trend", branchId],
    queryFn: ({ signal }) => fetchBranchTrend(client, branchId, signal),
  });
}

/** The API's points, with each day's value a week before alongside it. */
export function trendFromPulse(pulse: SalesPulse): TrendPoint[] {
  const points = pulse.salesTrend ?? pulse.salesTrend7d ?? [];
  return points
    .filter((point): point is { date: string; value: number } => typeof point.date === "string")
    .map((point, index) => ({
      date: point.date,
      value: Number(point.value) || 0,
      previous:
        pulse.previousSalesTrend?.[index] === undefined
          ? null
          : Number(pulse.previousSalesTrend[index]!.value) || 0,
    }));
}

/**
 * Every branch's days added up by date, oldest first. `null` when no branch could be read, so the
 * chart stays hidden; a branch still loading or refused is left out of the sum.
 */
export function mergeTrends(
  series: readonly (TrendPoint[] | null | undefined)[],
): TrendPoint[] | null {
  const byDate = new Map<string, TrendPoint>();
  let any = false;
  for (const points of series) {
    if (!points) continue;
    any = true;
    for (const point of points) {
      const sum = byDate.get(point.date);
      byDate.set(point.date, {
        date: point.date,
        value: (sum?.value ?? 0) + point.value,
        previous:
          point.previous === null || (sum && sum.previous === null)
            ? null
            : (sum?.previous ?? 0) + point.previous,
      });
    }
  }
  if (!any) return null;
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-TREND_DAYS);
}

/**
 * The 7 days against the 7 before, as a whole percent: 8 for "Up 8%". `null` when the week before
 * had no sales to compare with.
 */
export function weekChange(points: readonly TrendPoint[]): number | null {
  if (!points.length || points.some((point) => point.previous === null)) return null;
  const now = points.reduce((sum, point) => sum + point.value, 0);
  const before = points.reduce((sum, point) => sum + (point.previous ?? 0), 0);
  if (before <= 0) return null;
  return Math.round(((now - before) / before) * 100);
}

/** "Up 8% on the week before", "Down 3% on the week before", "Same as the week before". */
export function weekChangeText(change: number): string {
  if (change === 0) return t(words.sameAsWeekBefore);
  return t(change > 0 ? words.upOnWeekBefore : words.downOnWeekBefore, {
    percent: Math.abs(change),
  });
}

/**
 * The short words in the chip beside "Sales today", so it fits a small phone next to the label
 * (Dec 17): "12% vs last week", with an up or down arrow drawn beside it. `weekChangeText` stays
 * the full sentence for screen readers.
 */
export function weekChangeShort(change: number): {
  text: string;
  direction: "up" | "down" | "same";
} {
  if (change === 0) return { text: t(words.sameAsLastWeek), direction: "same" };
  return {
    text: t(words.vsLastWeek, { percent: Math.abs(change) }),
    direction: change > 0 ? "up" : "down",
  };
}

/** Each bar's height as a percent of the tallest day; a day with sales shows at least a sliver. */
export function barHeights(points: readonly TrendPoint[]): number[] {
  const max = Math.max(0, ...points.map((point) => point.value));
  return points.map((point) => {
    if (max <= 0 || point.value <= 0) return 0;
    return Math.max(4, Math.round((point.value / max) * 100));
  });
}

/** "Mon" under a bar, and "Today" under the last one. */
export function dayLabel(date: string, isLast: boolean): string {
  if (isLast) return t(words.today);
  return localDateWords(
    new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", {
      weekday: "short",
      timeZone: "UTC",
    }),
  );
}

/** "Thu 10 Dec", for the headline when a past bar is picked. */
export function dayTitle(date: string): string {
  return localDateWords(
    new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    }),
  );
}
