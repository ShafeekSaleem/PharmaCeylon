import type { OwnerTargetBranch } from "@pharmaceylon/shared";
import { t } from "../i18n/words";
import { formatMoney } from "../ui/format";
import { ownerDateWords } from "./dates";
import { ownerPlansWords } from "./ownerPlans.words";

/** Phone plan Phase 3 item 5: how "Monthly targets" reads. Kept apart from the screen. */

/** "December", or "January 2027" when it is another year than `sameYearAs`. */
export function monthName(yearMonth: string, sameYearAs?: string): string {
  const date = new Date(`${yearMonth}-01T00:00:00Z`);
  const showYear = sameYearAs !== undefined && sameYearAs.slice(0, 4) !== yearMonth.slice(0, 4);
  return ownerDateWords(
    date.toLocaleDateString("en-GB", {
      month: "long",
      ...(showYear ? { year: "numeric" } : {}),
      timeZone: "UTC",
    }),
  );
}

/** Share of the target reached, 0 to 100 and beyond, or null with no target. */
export function percentOf(sales: number, target: number | null): number | null {
  if (target === null || target <= 0) return null;
  return Math.round((sales / target) * 100);
}

/** "LKR 610,000.00 of LKR 1,000,000.00 · 61%" or "LKR 610,000.00 so far · no target". */
export function progressLine(sales: number, target: number | null): string {
  const percent = percentOf(sales, target);
  return percent === null
    ? t(ownerPlansWords.targetsNoTargetSet, { amount: formatMoney(sales) })
    : t(ownerPlansWords.targetsProgress, {
        sales: formatMoney(sales),
        target: formatMoney(target!),
        percent,
      });
}

/** What the rest of the month needs: "LKR 30,000.00 a day for 13 days" or "Target reached". */
export function paceLine(branch: OwnerTargetBranch): string | null {
  const { target, sales, daysLeft, perDayNeeded } = branch.thisMonth;
  if (target === null || perDayNeeded === null) return null;
  if (sales >= target) return t(ownerPlansWords.targetsReached);
  return t(ownerPlansWords.targetsPace, { amount: formatMoney(perDayNeeded), count: daysLeft });
}

/**
 * A target typed on the phone, as a number: digits, with commas and spaces ignored and up to
 * two decimals. Null for anything else, zero included.
 */
export function parseTarget(typed: string): number | null {
  const clean = typed.replace(/[,\s]/g, "").replace(/^LKR/i, "");
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(clean)) return null;
  const value = Number(clean);
  return value > 0 ? value : null;
}
