import type {
  OwnerDigest,
  OwnerDigestBranch,
  OwnerDigestCash,
  OwnerDigestKind,
  OwnerDigestSales,
} from "@pharmaceylon/shared";
import { OWNER_DIGEST_CLOSE_TIMES } from "@pharmaceylon/shared";
import { type Phrase, t } from "../i18n/words";
import { formatMoney } from "../ui/format";
import { ownerDateWords } from "./dates";
import { ownerWords } from "./owner.words";

/**
 * Phone plan Phase 3 item 1: how the morning and day-close summaries read. Kept apart from the
 * screen so it can be tested.
 */

/** Each tab's label is a phrase, put in the chosen language when the screen draws it. */
export const DIGEST_TABS: readonly { kind: OwnerDigestKind; label: Phrase }[] = [
  { kind: "morning", label: ownerWords.digestMorning },
  { kind: "close", label: ownerWords.digestClose },
];

/** "Friday 18 December": the day a summary covers. */
export function digestDayLabel(dateKey: string): string {
  return ownerDateWords(
    new Date(`${dateKey}T00:00:00Z`).toLocaleDateString("en-GB", {
      weekday: "long",
      day: "numeric",
      month: "long",
      timeZone: "UTC",
    }),
  );
}

export function digestHeading(digest: Pick<OwnerDigest, "kind" | "dateKey">): string {
  const day = digestDayLabel(digest.dateKey);
  return t(digest.kind === "morning" ? ownerWords.digestYesterday : ownerWords.digestTodaySoFar, {
    day,
  });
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
  const day = ownerDateWords(
    new Date(`${lastWeekKey}T00:00:00Z`).toLocaleDateString("en-GB", {
      weekday: "long",
      timeZone: "UTC",
    }),
  );
  const change = changeOnLastWeek(sales, lastWeek);
  if (change === null) {
    if (lastWeek.total > 0) return null;
    return t(running ? ownerWords.digestNoSalesLastByNow : ownerWords.digestNoSalesLast, { day });
  }
  if (change === 0) {
    return t(running ? ownerWords.digestSameAsLastByNow : ownerWords.digestSameAsLast, { day });
  }
  const phrase =
    change > 0
      ? running
        ? ownerWords.digestUpOnLastByNow
        : ownerWords.digestUpOnLast
      : running
        ? ownerWords.digestDownOnLastByNow
        : ownerWords.digestDownOnLast;
  return t(phrase, { percent: Math.abs(change), day });
}

/** "LKR 48,200.00 from 63 sales". */
export function salesLine(sales: OwnerDigestSales): string {
  return t(ownerWords.digestSalesLine, { amount: formatMoney(sales.total), count: sales.count });
}

/** One line for the cash at a branch: closed shifts and what was short or over. */
export function cashLine(cash: OwnerDigestCash): string {
  const parts: string[] = [];
  if (cash.closedShifts === 0) parts.push(t(ownerWords.digestNoShiftsClosed));
  else parts.push(t(ownerWords.digestShiftsClosed, { count: cash.closedShifts }));
  if (cash.openShifts > 0) parts.push(t(ownerWords.digestStillOpen, { count: cash.openShifts }));
  if (cash.short > 0) parts.push(t(ownerWords.amountShort, { amount: formatMoney(cash.short) }));
  if (cash.over > 0) parts.push(t(ownerWords.amountOver, { amount: formatMoney(cash.over) }));
  if (cash.closedShifts > 0 && cash.short === 0 && cash.over === 0) {
    parts.push(t(ownerWords.digestCashMatched));
  }
  return parts.join(" · ");
}

/** "Counter 1 · Nimal · LKR 250.00 short". */
export function differenceLine(difference: OwnerDigestCash["differences"][number]): string {
  const amount =
    difference.difference < 0
      ? t(ownerWords.amountShort, { amount: formatMoney(-difference.difference) })
      : t(ownerWords.amountOver, { amount: formatMoney(difference.difference) });
  const counter =
    difference.counterName ?? t(ownerWords.shiftNumber, { number: difference.shiftNumber });
  return [counter, difference.staffName, amount]
    .filter(Boolean)
    .join(" · ");
}

/** Whether a branch has anything the person may see. */
export function branchShown(branch: OwnerDigestBranch): boolean {
  return branch.sales !== null || branch.cash !== null;
}

/** "3 decisions are waiting" or "Nothing is waiting on you". */
export function needsYouLine(needsYou: OwnerDigest["needsYou"]): string {
  if (needsYou.decisions === 0 && needsYou.alerts === 0) return t(ownerWords.digestNothingWaiting);
  const parts: string[] = [];
  if (needsYou.decisions > 0) {
    parts.push(t(ownerWords.digestDecisionsWaiting, { count: needsYou.decisions }));
  }
  if (needsYou.alerts > 0) {
    parts.push(t(ownerWords.digestUnreadAlerts, { count: needsYou.alerts }));
  }
  return parts.join(" · ");
}

/** "8 PM": the close time choices on the profile page. */
export function closeTimeLabel(time: string): string {
  const hour = Number(time.slice(0, 2));
  return t(ownerWords.digestCloseTime, { hour: hour > 12 ? hour - 12 : hour });
}

export const CLOSE_TIME_CHOICES = OWNER_DIGEST_CLOSE_TIMES;
