import { formatDayMonth, formatDisplayDate } from "@pharmaceylon/shared";

/** A prescription ending this many days ahead or sooner is flagged as running out. */
export const RUNS_OUT_DAYS = 30;

export type Validity = { label: string; tone: "plain" | "warn" | "late" };

/**
 * The "Valid" cell from the UI1 Phase 5 board. `validUntil` is a calendar date (UTC midnight),
 * compared with today's calendar date on this computer.
 */
export function validityLabel(validUntil: string | null, today: Date = new Date()): Validity {
  if (!validUntil) return { label: "No end date", tone: "plain" };
  const end = new Date(validUntil);
  const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const days = Math.round((end.getTime() - todayUtc) / 86_400_000);
  const utc = { timeZone: "UTC" };
  if (days < 0) return { label: `Expired ${formatDayMonth(end, utc)}`, tone: "late" };
  if (days <= RUNS_OUT_DAYS) return { label: `Runs out ${formatDayMonth(end, utc)}`, tone: "warn" };
  return { label: `Until ${formatDisplayDate(end, utc)}`, tone: "plain" };
}
