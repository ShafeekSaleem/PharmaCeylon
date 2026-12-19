import type { TodayBranchSnapshot } from "../api/dashboard";
import { formatMoney } from "../ui/format";

/**
 * Target progress on Today (phone phase 2): today's sales against the day's target and the
 * month's sales so far against the month's, from the targets set on the web (Settings >
 * Branches). The daily target is the month's spread evenly over its days, as the web works it out.
 *
 * "All branches" adds up only the branches that have a target, and their own sales, so a branch
 * without one doesn't make the others look behind; the line then says how many branches count.
 */
export type TargetProgress = {
  key: "day" | "month";
  label: string;
  sold: number;
  target: number;
  /** Whole percent of the target reached; may pass 100. */
  percent: number;
  /** The bar's width, 0 to 100. */
  fill: number;
  reached: boolean;
  /** "2 of 3 branches" when only some branches have a target; `null` when all do. */
  branches: string | null;
};

function progress(
  key: TargetProgress["key"],
  label: string,
  sold: number,
  target: number,
  counted: number,
  of: number,
): TargetProgress {
  const percent = Math.max(0, Math.round((sold / target) * 100));
  return {
    key,
    label,
    sold,
    target,
    percent,
    fill: Math.min(100, percent),
    reached: sold >= target,
    branches: counted < of ? `${counted} of ${of} branches` : null,
  };
}

/**
 * The bars to show, day first then month. A bar shows only when at least one branch whose sales
 * loaded has that target (above zero) and, for the month, its month so far.
 */
export function targetProgress(
  snapshots: readonly (TodayBranchSnapshot | undefined)[],
): TargetProgress[] {
  let dayTarget = 0;
  let daySold = 0;
  let dayCounted = 0;
  let monthTarget = 0;
  let monthSold = 0;
  let monthCounted = 0;
  let reporting = 0;
  for (const snapshot of snapshots) {
    if (!snapshot?.sales) continue;
    reporting += 1;
    const target = snapshot.target;
    if (!target) continue;
    if (target.daily !== null && target.daily > 0) {
      dayTarget += target.daily;
      daySold += snapshot.sales.total;
      dayCounted += 1;
    }
    if (target.monthly !== null && target.monthly > 0 && target.month !== null) {
      monthTarget += target.monthly;
      monthSold += target.month;
      monthCounted += 1;
    }
  }
  const bars: TargetProgress[] = [];
  if (dayCounted > 0) {
    bars.push(progress("day", "Today", daySold, dayTarget, dayCounted, reporting));
  }
  if (monthCounted > 0) {
    bars.push(progress("month", "This month", monthSold, monthTarget, monthCounted, reporting));
  }
  return bars;
}

/** The words beside a bar: "62% of LKR 10,000". */
export function targetLine(bar: TargetProgress): string {
  return `${bar.percent}% of ${formatMoney(bar.target)}`;
}

/** What a screen reader says for a bar. */
export function targetSpoken(bar: TargetProgress): string {
  const where = bar.branches ? ` (${bar.branches})` : "";
  const state = bar.reached ? "Target reached. " : "";
  return `${bar.label} target${where}: ${state}${formatMoney(bar.sold)} of ${formatMoney(bar.target)}, ${bar.percent}%`;
}
