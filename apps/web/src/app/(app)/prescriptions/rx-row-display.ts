import { formatDisplayDate } from "@pharmaceylon/shared";

/** A prescription ending this many days ahead or sooner runs out soon, as on the customers list. */
export const RUNS_OUT_DAYS = 14;

const DAY_MS = 86_400_000;

/** A calendar date stored as UTC midnight, in words. */
export function calendarDate(value: string): string {
  return formatDisplayDate(value, { timeZone: "UTC" });
}

/**
 * The day a prescription's end date is judged by: the UTC day, as checkout and the register do. In
 * Sri Lanka it turns over at 05:30. This computer's own day would call a prescription expired, or a
 * sale late, in the hours after midnight while checkout still accepts it.
 */
function checkoutDay(at: Date): number {
  return Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate());
}

/** Whole days from a stored calendar date to `at`, by checkout's day; negative when still ahead. */
export function daysSince(date: string, at: Date): number {
  return Math.round((checkoutDay(at) - new Date(date).getTime()) / DAY_MS);
}

/** Whole days from a stored calendar date to the date `at` is shown as on this computer. */
export function daysUntilShown(date: string, at: Date): number {
  const shown = Date.UTC(at.getFullYear(), at.getMonth(), at.getDate());
  return Math.round((shown - new Date(date).getTime()) / DAY_MS);
}

/** Whole days from one stored calendar date to another. */
export function daysBetweenDates(from: string, to: string): number {
  return Math.round((new Date(to).getTime() - new Date(from).getTime()) / DAY_MS);
}

export function dayCount(days: number): string {
  return `${days} day${days === 1 ? "" : "s"}`;
}

/** "today", "tomorrow" or "in 9 days". */
export function inDays(days: number): string {
  return days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${dayCount(days)}`;
}

/** "yesterday" or "21 days ago". */
export function daysAgo(days: number): string {
  return days === 0 ? "today" : days === 1 ? "yesterday" : `${dayCount(days)} ago`;
}

export type Validity = {
  state: "open" | "valid" | "soon" | "expired";
  /** The end date, or null when none was recorded. */
  date: string | null;
  /** How long is left, or how long ago it ended; null without an end date. */
  detail: string | null;
  /** Negative once it has ended. */
  daysLeft: number | null;
};

/** `validUntil` is a calendar date, compared with the day checkout goes by. */
export function validityOf(validUntil: string | null, today: Date = new Date()): Validity {
  if (!validUntil) return { state: "open", date: null, detail: null, daysLeft: null };
  const date = calendarDate(validUntil);
  const daysLeft = -daysSince(validUntil, today) || 0;
  if (daysLeft < 0) return { state: "expired", date, detail: `Ended ${daysAgo(-daysLeft)}`, daysLeft };
  if (daysLeft <= RUNS_OUT_DAYS) return { state: "soon", date, detail: `Runs out ${inDays(daysLeft)}`, daysLeft };
  return { state: "valid", date, detail: `${dayCount(daysLeft)} left`, daysLeft };
}

/**
 * How many days after the prescription ended this was dispensed; 0 for a sale checkout would have
 * allowed. Counted to the date the sale is shown with, so the two agree on screen.
 */
export function daysLate(validUntil: string | null, dispensedAt: string): number {
  if (!validUntil) return 0;
  const at = new Date(dispensedAt);
  return daysSince(validUntil, at) > 0 ? Math.max(1, daysUntilShown(validUntil, at)) : 0;
}

/** The header's "1 runs out tomorrow", or null when none does. */
export function runsOutLine(
  runsOut: { count: number; soonest: string | null },
  today: Date = new Date(),
): string | null {
  if (runsOut.count === 0) return null;
  if (runsOut.count === 1 && runsOut.soonest)
    return `1 runs out ${inDays(Math.max(0, -daysSince(runsOut.soonest, today)))}`;
  return `${runsOut.count} run out within ${RUNS_OUT_DAYS} days`;
}
