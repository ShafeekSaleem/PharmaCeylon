import { branchDateKey } from "./branch-date";

const PHARMACY_TIME_ZONE = "Asia/Colombo";

/**
 * The pharmacy's calendar day at `at`, as UTC midnight: directly comparable with a date the API
 * stores as one (a prescription's end date). Checkout and the register count days the same way, so
 * a computer set to another time zone doesn't call a prescription expired while it can be sold on.
 */
export function pharmacyDay(at: Date = new Date()): number {
  return Date.parse(`${branchDateKey(PHARMACY_TIME_ZONE, at.getTime())}T00:00:00Z`);
}
