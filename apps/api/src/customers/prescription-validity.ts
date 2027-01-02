import type { Prisma } from "@prisma/client";
import { addDays, businessToday, safeTimeZone } from "../common/business-date.util";

/** How long a prescription with no end date of its own lasts, when the pharmacy hasn't chosen. */
export const DEFAULT_PRESCRIPTION_VALIDITY_MONTHS = 3;

/** The pharmacy's rule and its calendar day, read once per request. */
export type ValidityRule = {
  /** Months from the issue date; 0 = a prescription with no end date never ends. */
  months: number;
  /** The pharmacy's current day, as UTC midnight. */
  today: Date;
};

/** The same day `months` later, or that month's last day: 30 Nov + 3 = 28 Feb. */
export function addMonths(date: Date, months: number): Date {
  const first = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(date.getUTCDate(), lastDay)));
}

/** The end date the rule gives one issued on `issuedOn`; null when the rule is off. */
export function endByRule(issuedOn: Date, months: number): Date | null {
  return months > 0 ? addMonths(issuedOn, months) : null;
}

/** The earliest issue date whose end by the rule is `day` or later. */
export function earliestIssueEnding(day: Date, months: number): Date {
  let issue = addMonths(day, -months);
  // Month ends don't line up (31 May less 3 months is 28 Feb, which ends 28 May), so step forward.
  while (addMonths(issue, months) < day) issue = addDays(issue, 1);
  return issue;
}

type ValidityRow = { issuedOn: Date; validUntil: Date | null; validUntilByRule: boolean };

/**
 * When one prescription ends and who said so: the doctor (or whoever recorded it), or the
 * pharmacy's rule. `expired` is the day after, on the pharmacy's own calendar.
 */
export function validityOf(row: ValidityRow, rule: ValidityRule) {
  const validUntil = row.validUntil ?? endByRule(row.issuedOn, rule.months);
  const source = !validUntil ? null : row.validUntil && !row.validUntilByRule ? "recorded" : "rule";
  return {
    validUntil,
    validUntilSource: source as "recorded" | "rule" | null,
    expired: validUntil !== null && validUntil < rule.today,
  };
}

/** Ends on `day` or later, or never. */
export function endsFrom(rule: ValidityRule, day: Date = rule.today): Prisma.PrescriptionWhereInput {
  return {
    OR: [
      { validUntil: { gte: day } },
      rule.months > 0
        ? { validUntil: null, issuedOn: { gte: earliestIssueEnding(day, rule.months) } }
        : { validUntil: null },
    ],
  };
}

/** Ended before `day`. */
export function endedBefore(rule: ValidityRule, day: Date = rule.today): Prisma.PrescriptionWhereInput {
  if (rule.months === 0) return { validUntil: { lt: day } };
  return {
    OR: [
      { validUntil: { lt: day } },
      { validUntil: null, issuedOn: { lt: earliestIssueEnding(day, rule.months) } },
    ],
  };
}

/** Ends from `from` to `to`, both included. One that never ends is not in it. */
export function endsBetween(rule: ValidityRule, from: Date, to: Date): Prisma.PrescriptionWhereInput {
  if (rule.months === 0) return { validUntil: { gte: from, lte: to } };
  return {
    OR: [
      { validUntil: { gte: from, lte: to } },
      {
        validUntil: null,
        issuedOn: {
          gte: earliestIssueEnding(from, rule.months),
          lt: earliestIssueEnding(addDays(to, 1), rule.months),
        },
      },
    ],
  };
}

/** The pharmacy's rule and today, in its own time zone. */
export async function readValidityRule(
  db: Pick<Prisma.TransactionClient, "tenant">,
  tenantId: string,
  now = new Date(),
): Promise<ValidityRule> {
  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { timezone: true, settings: { select: { prescriptionValidityMonths: true } } },
  });
  return {
    months: tenant?.settings?.prescriptionValidityMonths ?? DEFAULT_PRESCRIPTION_VALIDITY_MONTHS,
    today: businessToday(safeTimeZone(tenant?.timezone), now),
  };
}
