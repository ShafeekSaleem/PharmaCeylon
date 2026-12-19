/**
 * Phone app plan, Phase 3 item 1: the morning summary (yesterday) and the day-close summary
 * (today), one push each with generic words (D5). The phone reads the figures signed in, from
 * `GET /owner/digest`.
 */
export const OWNER_DIGEST_KINDS = ["morning", "close"] as const;
export type OwnerDigestKind = (typeof OWNER_DIGEST_KINDS)[number];

/** The day-close summary times a person can pick, pharmacy time. */
export const OWNER_DIGEST_CLOSE_TIMES = ["20:00", "21:00", "22:00", "23:00"] as const;
export type OwnerDigestCloseTime = (typeof OWNER_DIGEST_CLOSE_TIMES)[number];
export const OWNER_DIGEST_DEFAULT_CLOSE_TIME: OwnerDigestCloseTime = "22:00";
/** The morning summary goes out from this time, pharmacy time. */
export const OWNER_DIGEST_MORNING_TIME = "07:30";

/** The notice that carries a summary: one per person, kind and pharmacy day. */
export const OWNER_DIGEST_NOTICE_PREFIX = "phone-digest:";

export function ownerDigestNoticeKey(kind: OwnerDigestKind, dateKey: string): string {
  return `${OWNER_DIGEST_NOTICE_PREFIX}${kind}:${dateKey}`;
}

/** The summary a notice stands for, from its `metadata` (`{ digest, date }`), or null. */
export function ownerDigestOf(
  metadata: unknown,
): { kind: OwnerDigestKind; dateKey: string } | null {
  if (typeof metadata !== "object" || metadata === null) return null;
  const { digest, date } = metadata as { digest?: unknown; date?: unknown };
  if (digest !== "morning" && digest !== "close") return null;
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return { kind: digest, dateKey: date };
}

export type OwnerDigestSales = { total: number; count: number };

/** One counter shift closed that day whose counted cash differed from what was expected. */
export type OwnerDigestCashDifference = {
  shiftId: string;
  shiftNumber: string;
  counterName: string | null;
  staffName: string | null;
  /** Counted − expected, in LKR (negative is short). */
  difference: number;
  note: string | null;
  closedAt: string;
};

export type OwnerDigestCash = {
  closedShifts: number;
  /** Shifts still open when the summary was read (the day-close summary only). */
  openShifts: number;
  short: number;
  over: number;
  differences: OwnerDigestCashDifference[];
};

export type OwnerDigestBranch = {
  branchId: string;
  name: string;
  /** That day's sales, refunds taken off; null without `sales.view` there. */
  sales: OwnerDigestSales | null;
  /** The same weekday a week before, up to the same time of day for the day-close summary. */
  lastWeek: OwnerDigestSales | null;
  /** Null without `tenant.management` there. */
  cash: OwnerDigestCash | null;
};

export type OwnerDigest = {
  kind: OwnerDigestKind;
  /** The pharmacy day it covers: yesterday for the morning summary, today for the day close. */
  dateKey: string;
  lastWeekKey: string;
  asOf: string;
  branches: OwnerDigestBranch[];
  /** What is waiting on this person now. */
  needsYou: { decisions: number; alerts: number };
};
