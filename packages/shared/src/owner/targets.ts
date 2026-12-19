/**
 * Phone plan Phase 3 item 5: each branch against its month's sales target (`GET /owner/targets`),
 * and next month's target, which the phone sets with the web's own
 * `PUT /analytics/branch-monthly-targets`. Money in LKR; sales are after refunds.
 */
export type OwnerTargetThisMonth = {
  yearMonth: string;
  target: number | null;
  /** Sales so far this month. */
  sales: number;
  /** Days left in the month, today included. */
  daysLeft: number;
  /** What each remaining day needs to sell to reach the target; null with no target. */
  perDayNeeded: number | null;
};

export type OwnerTargetBranch = {
  branchId: string;
  name: string;
  thisMonth: OwnerTargetThisMonth;
  lastMonth: { yearMonth: string; target: number | null; sales: number };
  nextMonth: { yearMonth: string; target: number | null };
  /** `analytics.manage_targets` at this branch: may set next month's target. */
  maySet: boolean;
};

export type OwnerTargets = { asOf: string; todayKey: string; branches: OwnerTargetBranch[] };
