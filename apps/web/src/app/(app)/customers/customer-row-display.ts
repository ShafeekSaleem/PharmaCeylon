import { formatDayMonth } from "@pharmaceylon/shared";
import { formatMoney } from "@/lib/money";
import { pharmacyDay } from "@/lib/pharmacy-day";
import type { CustomerListItem } from "./types";
import { formatDate } from "./utils";

/** A prescription ending this many days ahead or sooner is flagged on the list. */
export const RUNS_OUT_SOON_DAYS = 14;

/** "43 visits" under the date of the last one; null for someone who hasn't bought yet. */
export function visitsLabel(row: CustomerListItem): string | null {
  const n = row._count.sales;
  return n === 0 ? null : `${n} visit${n === 1 ? "" : "s"}`;
}

/** The Bought cell: everything posted, or null for "—". */
export function boughtLabel(row: CustomerListItem): string | null {
  return row._count.sales > 0 && row.spend ? formatMoney(row.spend) : null;
}

export function lastVisitLabel(row: CustomerListItem): string {
  return row.lastVisitAt ? formatDate(row.lastVisitAt) : "Never";
}

/** "2 active" plus "Runs out 15 Dec" when the soonest one ends within two weeks. */
export function prescriptionLine(
  row: CustomerListItem,
  today: Date = new Date(),
): { main: string; runsOut: string | null } {
  const active = row.activePrescriptions;
  if (active === undefined) {
    const n = row._count.prescriptions;
    return { main: n === 0 ? "None" : `${n} on file`, runsOut: null };
  }
  const main = active === 0 ? (row._count.prescriptions > 0 ? "None active" : "None") : `${active} active`;
  if (!row.nextPrescriptionEnd || active === 0) return { main, runsOut: null };
  const end = new Date(row.nextPrescriptionEnd);
  const days = Math.round((end.getTime() - pharmacyDay(today)) / 86_400_000);
  return {
    main,
    runsOut: days <= RUNS_OUT_SOON_DAYS ? `Runs out ${formatDayMonth(end, { timeZone: "UTC" })}` : null,
  };
}

/** The Owes cell: the amount when they owe money, null for "—". */
export function owesLabel(row: CustomerListItem): string | null {
  if (!row.owes || Number(row.owes) <= 0) return null;
  return formatMoney(row.owes);
}
