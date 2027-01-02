/**
 * The last day a prescription issued on `issuedOn` (`YYYY-MM-DD`) may be dispensed on when the
 * doctor wrote no end date: the same day `months` later, or that month's last day when it has no
 * such day (30 Nov + 3 months = 28 Feb). Null when the pharmacy's rule is off (0) or the date
 * isn't one. The server decides; a counter shows the same day before anything is saved.
 */
export function prescriptionEndByRule(issuedOn: string, months: number): string | null {
  const issued = new Date(`${issuedOn}T00:00:00Z`);
  if (months <= 0 || Number.isNaN(issued.getTime())) return null;
  return addCalendarMonths(issued, months).toISOString().slice(0, 10);
}

/** The same calendar day `months` later (or earlier), or that month's last day. UTC midnight dates. */
export function addCalendarMonths(date: Date, months: number): Date {
  const first = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(date.getUTCDate(), lastDay)));
}
