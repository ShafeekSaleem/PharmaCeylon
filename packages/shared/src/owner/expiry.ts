/**
 * Phone plan Phase 3 item 5: the value of stock that expires soon, per branch
 * (`GET /owner/expiry-risk`). Retail value at the batch's selling price; cost value only with
 * `costs.view`. Batches still waiting for a real expiry date are left out.
 */
export type OwnerExpiryFigure = {
  batches: number;
  units: number;
  retail: number;
  cost: number | null;
};

export type OwnerExpiryBucket = OwnerExpiryFigure & {
  /** Expires within this many days: 30, 60 or 90 (each bucket after the one before). */
  withinDays: 30 | 60 | 90;
};

export type OwnerExpiryBranch = {
  branchId: string;
  name: string;
  buckets: OwnerExpiryBucket[];
  /** Already past its expiry date and still on hand. */
  expired: OwnerExpiryFigure;
};

export type OwnerExpiryRisk = { asOf: string; todayKey: string; branches: OwnerExpiryBranch[] };
