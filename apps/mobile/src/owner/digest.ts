import type {
  OwnerDigest,
  OwnerDigestBranch,
  OwnerDigestCash,
  OwnerDigestKind,
  OwnerDigestSales,
} from "@pharmaceylon/shared";
import { OWNER_DIGEST_CLOSE_TIMES } from "@pharmaceylon/shared";
import { formatMoney, plural } from "../ui/format";

/**
 * Phone plan Phase 3 item 1: how the morning and day-close summaries read. Kept apart from the
 * screen so it can be tested.
 */

export const DIGEST_TABS: readonly { kind: OwnerDigestKind; label: string }[] = [
  { kind: "morning", label: "Morning" },
  { kind: "close", label: "Day close" },
];

/** "Friday 18 December": the day a summary covers. */
export function digestDayLabel(dateKey: string): string {
  return new Date(`${dateKey}T00:00:00Z`).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
}

export function digestHeading(digest: Pick<OwnerDigest, "kind" | "dateKey">): string {
  return digest.kind === "morning"
    ? `Yesterday, ${digestDayLabel(digest.dateKey)}`
    : `Today so far, ${digestDayLabel(digest.dateKey)}`;
}

/** Percent change on last week, or null when last week had no sales to compare with. */
export function changeOnLastWeek(
  sales: OwnerDigestSales | null,
  lastWeek: OwnerDigestSales | null,
): number | null {
  if (!sales || !lastWeek || lastWeek.total <= 0) return null;
  return Math.round(((sales.total - lastWeek.total) / lastWeek.total) * 100);
}

/** "Up 12% on last Friday", "Down 3% on last Friday", "Same as last Friday". */
export function lastWeekText(
  sales: OwnerDigestSales | null,
  lastWeek: OwnerDigestSales | null,
  lastWeekKey: string,
  running: boolean,
): string | null {
  if (!sales || !lastWeek) return null;
  const day = new Date(`${lastWeekKey}T00:00:00Z`).toLocaleDateString("en-GB", {
    weekday: "long",
    timeZone: "UTC",
  });
  const by = running ? " by this time" : "";
  const change = changeOnLastWeek(sales, lastWeek);
  if (change === null) {
    return lastWeek.total <= 0 ? `No sales last ${day}${by}` : null;
  }
  if (change === 0) return `Same as last ${day}${by}`;
  return `${change > 0 ? "Up" : "Down"} ${Math.abs(change)}% on last ${day}${by}`;
}

/** "LKR 48,200.00 from 63 sales". */
export function salesLine(sales: OwnerDigestSales): string {
  return `${formatMoney(sales.total)} from ${plural(sales.count, "sale")}`;
}

/** One line for the cash at a branch: closed shifts and what was short or over. */
export function cashLine(cash: OwnerDigestCash): string {
  const parts: string[] = [];
  if (cash.closedShifts === 0) parts.push("No shifts closed");
  else parts.push(`${plural(cash.closedShifts, "shift")} closed`);
  if (cash.openShifts > 0) parts.push(`${cash.openShifts} still open`);
  if (cash.short > 0) parts.push(`${formatMoney(cash.short)} short`);
  if (cash.over > 0) parts.push(`${formatMoney(cash.over)} over`);
  if (cash.closedShifts > 0 && cash.short === 0 && cash.over === 0) parts.push("cash matched");
  return parts.join(" · ");
}

/** "Counter 1 · Nimal · LKR 250.00 short". */
export function differenceLine(difference: OwnerDigestCash["differences"][number]): string {
  const amount =
    difference.difference < 0
      ? `${formatMoney(-difference.difference)} short`
      : `${formatMoney(difference.difference)} over`;
  return [difference.counterName ?? `Shift ${difference.shiftNumber}`, difference.staffName, amount]
    .filter(Boolean)
    .join(" · ");
}

/** Whether a branch has anything the person may see. */
export function branchShown(branch: OwnerDigestBranch): boolean {
  return branch.sales !== null || branch.cash !== null;
}

/** "3 decisions are waiting" or "Nothing is waiting on you". */
export function needsYouLine(needsYou: OwnerDigest["needsYou"]): string {
  if (needsYou.decisions === 0 && needsYou.alerts === 0) return "Nothing is waiting on you";
  const parts: string[] = [];
  if (needsYou.decisions > 0) {
    parts.push(`${plural(needsYou.decisions, "decision")} waiting`);
  }
  if (needsYou.alerts > 0) {
    parts.push(`${plural(needsYou.alerts, "unread alert")}`);
  }
  return parts.join(" · ");
}

/** "8 PM": the close time choices on the profile page. */
export function closeTimeLabel(time: string): string {
  const hour = Number(time.slice(0, 2));
  return `${hour > 12 ? hour - 12 : hour} PM`;
}

export const CLOSE_TIME_CHOICES = OWNER_DIGEST_CLOSE_TIMES;
