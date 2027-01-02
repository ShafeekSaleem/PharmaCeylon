import { formatDisplayDate } from "@pharmaceylon/shared";
import { pharmacyDay } from "@/lib/pharmacy-day";

/** A prescription ending this many days ahead or sooner runs out soon, as on the customers list. */
export const RUNS_OUT_DAYS = 14;

const DAY_MS = 86_400_000;

/** A calendar date stored as UTC midnight, in words. */
export function calendarDate(value: string): string {
  return formatDisplayDate(value, { timeZone: "UTC" });
}

/** Whole days from a stored calendar date to the pharmacy's day at `at`; negative when still ahead. */
export function daysSince(date: string, at: Date): number {
  return Math.round((pharmacyDay(at) - new Date(date).getTime()) / DAY_MS);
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

/** `validUntil` is a calendar date, compared with the pharmacy's day, as checkout does. */
export function validityOf(validUntil: string | null, today: Date = new Date()): Validity {
  if (!validUntil) return { state: "open", date: null, detail: null, daysLeft: null };
  const date = calendarDate(validUntil);
  const daysLeft = -daysSince(validUntil, today) || 0;
  if (daysLeft < 0) return { state: "expired", date, detail: `Ended ${daysAgo(-daysLeft)}`, daysLeft };
  if (daysLeft <= RUNS_OUT_DAYS) return { state: "soon", date, detail: `Runs out ${inDays(daysLeft)}`, daysLeft };
  return { state: "valid", date, detail: `${dayCount(daysLeft)} left`, daysLeft };
}

/**
 * How many days after the prescription ended this was dispensed; 0 for one in time. An end date the
 * pharmacy's rule worked out doesn't count: checkout never sells past one it knew of, so a sale
 * after it was made before there was a rule.
 */
export function daysLate(
  rx: { validUntil: string | null; validUntilSource?: "recorded" | "rule" | null },
  dispensedAt: string,
): number {
  if (!rx.validUntil || rx.validUntilSource === "rule") return 0;
  return Math.max(0, daysSince(rx.validUntil, new Date(dispensedAt)));
}

/** "3 months", or null when the rule is off or unknown. */
export function monthCount(months: number | undefined): string | null {
  return months ? `${months} month${months === 1 ? "" : "s"}` : null;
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
