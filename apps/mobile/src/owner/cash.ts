import type { OwnerCashBranch, OwnerCashShift } from "@pharmaceylon/shared";
import { formatMoney, plural } from "../ui/format";

/** Phone plan Phase 3 item 2: how "Cash by counter" reads. Kept apart from the screen. */

function clock(at: string): string {
  return new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

/** "Nimal · 08:30 to 14:30" or "Nimal · since 08:30". */
export function shiftTitle(shift: OwnerCashShift): string {
  const who = shift.staffName ?? `Shift ${shift.shiftNumber}`;
  return shift.closedAt
    ? `${who} · ${clock(shift.openedAt)} to ${clock(shift.closedAt)}`
    : `${who} · since ${clock(shift.openedAt)}`;
}

/** "Expected LKR 10,000.00 · counted LKR 9,750.00" or "Should hold LKR 14,000.00 so far". */
export function shiftCashLine(shift: OwnerCashShift): string {
  if (shift.countedCash === null) return `Should hold ${formatMoney(shift.expectedCash)} so far`;
  return `Expected ${formatMoney(shift.expectedCash)} · counted ${formatMoney(shift.countedCash)}`;
}

export type DifferenceTone = "short" | "over" | "matched" | "open";

/** "LKR 250.00 short", "LKR 50.00 over", "Matched" or "Still open". */
export function shiftDifference(shift: OwnerCashShift): { text: string; tone: DifferenceTone } {
  if (shift.difference === null) return { text: "Still open", tone: "open" };
  if (shift.difference < 0) return { text: `${formatMoney(-shift.difference)} short`, tone: "short" };
  if (shift.difference > 0) return { text: `${formatMoney(shift.difference)} over`, tone: "over" };
  return { text: "Matched", tone: "matched" };
}

/** One line for a branch: open shifts and what was short or over at close. */
export function branchCashLine(branch: OwnerCashBranch): string {
  const shifts = branch.counters.reduce((sum, counter) => sum + counter.shifts.length, 0);
  if (shifts === 0) return "No shifts that day";
  const parts = [plural(shifts, "shift")];
  if (branch.totals.openShifts > 0) parts.push(`${branch.totals.openShifts} open`);
  if (branch.totals.short > 0) parts.push(`${formatMoney(branch.totals.short)} short`);
  if (branch.totals.over > 0) parts.push(`${formatMoney(branch.totals.over)} over`);
  return parts.join(" · ");
}
