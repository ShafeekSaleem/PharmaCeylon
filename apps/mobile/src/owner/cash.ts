import type { OwnerCashBranch, OwnerCashShift } from "@pharmaceylon/shared";
import { t } from "../i18n/words";
import { formatMoney } from "../ui/format";
import { ownerWords } from "./owner.words";

/** Phone plan Phase 3 item 2: how "Cash by counter" reads. Kept apart from the screen. */

function clock(at: string): string {
  return new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

/** "Nimal · 08:30 to 14:30" or "Nimal · since 08:30". */
export function shiftTitle(shift: OwnerCashShift): string {
  const who = shift.staffName ?? t(ownerWords.shiftNumber, { number: shift.shiftNumber });
  const when = shift.closedAt
    ? t(ownerWords.cashFromTo, { from: clock(shift.openedAt), to: clock(shift.closedAt) })
    : t(ownerWords.cashSince, { time: clock(shift.openedAt) });
  return `${who} · ${when}`;
}

/** "Expected LKR 10,000.00 · counted LKR 9,750.00" or "Should hold LKR 14,000.00 so far". */
export function shiftCashLine(shift: OwnerCashShift): string {
  if (shift.countedCash === null) {
    return t(ownerWords.cashShouldHold, { amount: formatMoney(shift.expectedCash) });
  }
  return t(ownerWords.cashExpectedCounted, {
    expected: formatMoney(shift.expectedCash),
    counted: formatMoney(shift.countedCash),
  });
}

export type DifferenceTone = "short" | "over" | "matched" | "open";

/** "LKR 250.00 short", "LKR 50.00 over", "Matched" or "Still open". */
export function shiftDifference(shift: OwnerCashShift): { text: string; tone: DifferenceTone } {
  if (shift.difference === null) return { text: t(ownerWords.cashStillOpen), tone: "open" };
  if (shift.difference < 0) {
    return { text: t(ownerWords.amountShort, { amount: formatMoney(-shift.difference) }), tone: "short" };
  }
  if (shift.difference > 0) {
    return { text: t(ownerWords.amountOver, { amount: formatMoney(shift.difference) }), tone: "over" };
  }
  return { text: t(ownerWords.cashMatched), tone: "matched" };
}

/** One line for a branch: open shifts and what was short or over at close. */
export function branchCashLine(branch: OwnerCashBranch): string {
  const shifts = branch.counters.reduce((sum, counter) => sum + counter.shifts.length, 0);
  if (shifts === 0) return t(ownerWords.cashNoShifts);
  const parts = [t(ownerWords.cashShifts, { count: shifts })];
  if (branch.totals.openShifts > 0) {
    parts.push(t(ownerWords.cashOpenCount, { count: branch.totals.openShifts }));
  }
  if (branch.totals.short > 0) {
    parts.push(t(ownerWords.amountShort, { amount: formatMoney(branch.totals.short) }));
  }
  if (branch.totals.over > 0) {
    parts.push(t(ownerWords.amountOver, { amount: formatMoney(branch.totals.over) }));
  }
  return parts.join(" · ");
}
