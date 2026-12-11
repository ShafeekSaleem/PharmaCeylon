/**
 * C1 #397: the arithmetic of the loyalty programme, with no database. LoyaltyService and the
 * earning, redemption and tier paths call these so the rules live in one tested place.
 *
 * Money is worked in whole cents and points are whole numbers, always rounded down, so a member
 * is never given a fraction of a point and the ledger never disagrees with itself.
 */

/** The kinds of item the programme tells apart. Each can be switched on or off for earning. */
export type LoyaltyItemClass = "retail" | "otc" | "prescription_only" | "controlled";

export type LoyaltyItemFacts = {
  isControlled: boolean;
  requiresPrescription: boolean;
  /** Any sign that the item is a registered medicine (NMRA registration, link or schedule). */
  registrationNo?: string | null;
  nmraReferenceId?: string | null;
  schedule?: string | null;
};

/**
 * Controlled first, then prescription-only, then a registered medicine sold over the counter.
 * Anything else, such as toiletries, baby care or supplements with no registration, is retail.
 */
export function classifyLoyaltyItem(item: LoyaltyItemFacts): LoyaltyItemClass {
  if (item.isControlled) return "controlled";
  if (item.requiresPrescription) return "prescription_only";
  const registered = [item.registrationNo, item.nmraReferenceId, item.schedule].some(
    (value) => typeof value === "string" && value.trim() !== "",
  );
  return registered ? "otc" : "retail";
}

export type EarningSwitches = {
  earnRetail: boolean;
  earnOtc: boolean;
  earnPrescriptionOnly: boolean;
  earnControlled: boolean;
};

export function itemClassEarns(itemClass: LoyaltyItemClass, program: EarningSwitches): boolean {
  switch (itemClass) {
    case "retail":
      return program.earnRetail;
    case "otc":
      return program.earnOtc;
    case "prescription_only":
      return program.earnPrescriptionOnly;
    case "controlled":
      return program.earnControlled;
  }
}

/** A decimal amount (number, string or Prisma Decimal) as whole cents, rounded half up. */
export function toCents(amount: number | string | { toString(): string }): number {
  const text = typeof amount === "number" ? amount.toFixed(4) : amount.toString();
  const value = Number(text);
  if (!Number.isFinite(value)) throw new RangeError(`Not an amount: ${text}`);
  return Math.round(value * 100);
}

/** A multiplier such as 1.25 as hundredths (125), so the points maths stays in integers. */
export function toHundredths(multiplier: number | string | { toString(): string }): number {
  return Math.round(Number(multiplier.toString()) * 100);
}

export type EarnRate = {
  pointsPerSpendUnit: number;
  /** LKR of eligible spend per `pointsPerSpendUnit` points, e.g. 100. */
  spendUnit: number | string | { toString(): string };
};

/**
 * Points for eligible spend: `pointsPerSpendUnit` for every whole `spendUnit` (the base points),
 * then times the tier's multiplier, rounded down. LKR 4,999 at 1 per LKR 100 is 49 base points;
 * at 1.5x that is 73.
 */
export function pointsForSpend(
  eligibleSpend: number | string | { toString(): string },
  rate: EarnRate,
  multiplier: number | string | { toString(): string } = 1,
): number {
  const spendCents = toCents(eligibleSpend);
  const unitCents = toCents(rate.spendUnit);
  if (spendCents <= 0 || unitCents <= 0 || rate.pointsPerSpendUnit <= 0) return 0;
  const mult = toHundredths(multiplier);
  if (mult <= 0) return 0;
  const base = Math.floor(spendCents / unitCents) * rate.pointsPerSpendUnit;
  return Math.floor((base * mult) / 100);
}

/** When points earned at `occurredAt` expire: the same moment `months` calendar months later. */
export function expiryFor(occurredAt: Date, months: number): Date {
  const expiry = new Date(occurredAt.getTime());
  const day = expiry.getUTCDate();
  expiry.setUTCDate(1);
  expiry.setUTCMonth(expiry.getUTCMonth() + months);
  const lastDay = new Date(
    Date.UTC(expiry.getUTCFullYear(), expiry.getUTCMonth() + 1, 0),
  ).getUTCDate();
  expiry.setUTCDate(Math.min(day, lastDay));
  return expiry;
}

export type TierRule = {
  id: string;
  rank: number;
  qualifyingSpend: number | string | { toString(): string };
  minVisits: number;
};

/**
 * The highest tier whose spend and visit count are both met. The entry tier (lowest rank) is
 * where every member starts, whatever they have spent.
 */
export function qualifyingTier<T extends TierRule>(
  tiers: readonly T[],
  spend: number | string | { toString(): string },
  visits: number,
): T | null {
  const ordered = [...tiers].sort((a, b) => a.rank - b.rank);
  if (ordered.length === 0) return null;
  const spendCents = toCents(spend);
  let reached = ordered[0]!;
  for (const tier of ordered) {
    if (spendCents >= toCents(tier.qualifyingSpend) && visits >= tier.minVisits) reached = tier;
  }
  return reached;
}

/** The next tier up and what is left to reach it, for the progress bar. */
export function nextTierProgress<T extends TierRule>(
  tiers: readonly T[],
  current: T | null,
  spend: number | string | { toString(): string },
  visits: number,
): { tier: T; spendLeft: number; visitsLeft: number } | null {
  const ordered = [...tiers].sort((a, b) => a.rank - b.rank);
  const next = ordered.find((tier) => tier.rank > (current?.rank ?? -1));
  if (!next) return null;
  const spendLeftCents = Math.max(0, toCents(next.qualifyingSpend) - toCents(spend));
  return {
    tier: next,
    spendLeft: spendLeftCents / 100,
    visitsLeft: Math.max(0, next.minVisits - visits),
  };
}

export type RedemptionRules = {
  pointValue: number | string | { toString(): string };
  minRedeemPoints: number;
  maxRedeemPercent: number;
};

/**
 * How many points a member may spend on one bill: never more than their balance, the
 * programme's share of the bill, or the value of the lines that earn points. Below the minimum
 * nothing may be spent, so `max` is 0 and the counter offers nothing.
 */
export function redemptionLimits(input: {
  balance: number;
  billTotal: number | string | { toString(): string };
  eligibleTotal: number | string | { toString(): string };
  rules: RedemptionRules;
}): { min: number; max: number } {
  const valueCents = toCents(input.rules.pointValue);
  if (valueCents <= 0) return { min: input.rules.minRedeemPoints, max: 0 };
  const shareCents = Math.floor((toCents(input.billTotal) * input.rules.maxRedeemPercent) / 100);
  const byShare = Math.floor(shareCents / valueCents);
  const byEligible = Math.floor(toCents(input.eligibleTotal) / valueCents);
  const max = Math.max(0, Math.min(input.balance, byShare, byEligible));
  return { min: input.rules.minRedeemPoints, max: max >= input.rules.minRedeemPoints ? max : 0 };
}

/** What points are worth in LKR, for the tender line and the points-owed figure. */
export function pointsValue(points: number, pointValue: number | string | { toString(): string }): number {
  return (points * toCents(pointValue)) / 100;
}

export type OpenLot = { id: string; remainingPoints: number };
export type LotAllocation = { lotId: string; points: number };

/**
 * Take `points` from lots in the order given (the caller orders by expiry, oldest first).
 * Returns what each lot gives and any shortfall the lots could not cover.
 */
export function allocateFromLots(
  lots: readonly OpenLot[],
  points: number,
): { allocations: LotAllocation[]; shortfall: number } {
  if (!Number.isInteger(points) || points < 0) throw new RangeError(`Not a point count: ${points}`);
  const allocations: LotAllocation[] = [];
  let left = points;
  for (const lot of lots) {
    if (left === 0) break;
    if (lot.remainingPoints <= 0) continue;
    const take = Math.min(lot.remainingPoints, left);
    allocations.push({ lotId: lot.id, points: take });
    left -= take;
  }
  return { allocations, shortfall: left };
}

export type DefaultTier = {
  rank: number;
  name: string;
  qualifyingSpend: number;
  minVisits: number;
  earnMultiplier: number;
  memberDiscountPercent: number;
  freeDelivery: boolean;
  priority: boolean;
};

/**
 * Starting tiers, decided 11 Dec 2026 (#397). The owner and managers change any of them in
 * Settings › Customer loyalty. The Gold and Platinum member discount is not decided yet, so it
 * starts at 0% and the owner sets it.
 */
export const DEFAULT_LOYALTY_TIERS: readonly DefaultTier[] = [
  { rank: 0, name: "Member", qualifyingSpend: 0, minVisits: 0, earnMultiplier: 1, memberDiscountPercent: 0, freeDelivery: false, priority: false },
  { rank: 1, name: "Silver", qualifyingSpend: 25_000, minVisits: 0, earnMultiplier: 1.25, memberDiscountPercent: 0, freeDelivery: false, priority: false },
  { rank: 2, name: "Gold", qualifyingSpend: 75_000, minVisits: 4, earnMultiplier: 1.5, memberDiscountPercent: 0, freeDelivery: true, priority: true },
  { rank: 3, name: "Platinum", qualifyingSpend: 200_000, minVisits: 6, earnMultiplier: 2, memberDiscountPercent: 0, freeDelivery: true, priority: true },
];

/** The wording a customer agrees to at enrolment, decided 11 Dec 2026 (#397). */
export const LOYALTY_CONSENT_TEXT =
  "I agree to join the PharmaCeylon rewards programme. My mobile number and purchases will be used to give me points and member benefits, and I can leave at any time.";
