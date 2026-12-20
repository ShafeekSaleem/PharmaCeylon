import {
  formatDayMonth,
  type OwnerWeekly,
  type OwnerWeeklyMargin,
  type OwnerWeeklySlowMover,
  type OwnerWeeklyTopSeller,
} from "@pharmaceylon/shared";
import { formatMoney, plural } from "../ui/format";

/** Phone plan Phase 4 item 3: how the weekly report reads. Kept apart from the screen. */

/** "7 Dec" for the pharmacy day `2026-12-07`, whatever the phone's own zone. */
export function dayLabel(key: string): string {
  return formatDayMonth(`${key}T00:00:00Z`, { timeZone: "UTC" });
}

/** "Mon 7 Dec to Sun 13 Dec". */
export function weekLabel(weekStart: string, weekEnd: string): string {
  return `Mon ${dayLabel(weekStart)} to Sun ${dayLabel(weekEnd)}`;
}

/** The Monday `by` weeks after `weekStart` (negative for earlier). */
export function shiftWeek(weekStart: string, by: number): string {
  const at = new Date(`${weekStart}T00:00:00Z`).getTime() + by * 7 * 86_400_000;
  return new Date(at).toISOString().slice(0, 10);
}

/** Next week is offered up to the week still running. */
export function hasNextWeek(report: Pick<OwnerWeekly, "complete">): boolean {
  return report.complete;
}

/** Previous week is offered back to the oldest week the report keeps. */
export function hasPreviousWeek(report: Pick<OwnerWeekly, "weekStart" | "earliestWeek">): boolean {
  return report.weekStart > report.earliestWeek;
}

/**
 * "Up 12% on the week before", "Down 3% on the week before" or "Same as the week before"; null
 * when the week before sold nothing, so there is nothing to compare with.
 */
export function changeLine(sales: number, previousSales: number): string | null {
  if (previousSales <= 0) return null;
  const percent = Math.round(((sales - previousSales) / previousSales) * 100);
  if (percent === 0) return "Same as the week before";
  return percent > 0 ? `Up ${percent}% on the week before` : `Down ${-percent}% on the week before`;
}

/** "41 sales". */
export function salesCountLine(count: number): string {
  return plural(count, "sale");
}

/** "Margin LKR 400.00 (40%)", or without the share when there was no revenue. */
export function marginLine(margin: OwnerWeeklyMargin): string {
  const share = margin.percent !== null ? ` (${margin.percent}%)` : "";
  return `Margin ${formatMoney(margin.margin)}${share}`;
}

/** "40 units · LKR 2,400.00". */
export function topSellerLine(seller: OwnerWeeklyTopSeller): string {
  return `${plural(seller.units, "unit")} · ${formatMoney(seller.revenue)}`;
}

/** "120 on hand · LKR 4,000.00 · last sold 2 Nov" or "... · never sold here". */
export function slowMoverLine(mover: OwnerWeeklySlowMover): string {
  const last = mover.lastSoldKey ? `last sold ${dayLabel(mover.lastSoldKey)}` : "never sold here";
  return `${mover.onHand} on hand · ${formatMoney(mover.value)} · ${last}`;
}

/** "No sale in the 4 weeks to 13 Dec". */
export function slowMoverNote(weekEnd: string): string {
  return `No sale in the 4 weeks to ${dayLabel(weekEnd)}`;
}
