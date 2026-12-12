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

/** The wording a customer agrees to at enrolment, shared with the web and the counter. */
export { LOYALTY_CONSENT_TEXT } from "@pharmaceylon/shared";

/** One sale line as the earning rules see it. */
export type EarningLineInput = {
  productId: string;
  batchId: string;
  qty: number;
  itemClass: LoyaltyItemClass;
  lineTotal: number | string | { toString(): string };
  taxAmount: number | string | { toString(): string };
};

/** A line that earns, kept with the sale so a refund can take back its share later. */
export type EarningBasisLine = { productId: string; batchId: string; qty: number; eligibleCents: number };

export type SaleEarning = {
  /** Line totals after line discounts, excluding tax, of the lines that earn. */
  eligibleCents: number;
  /** The part that earns now: the eligible amount less the credit share, when credit waits. */
  earningCents: number;
  points: number;
  lines: EarningBasisLine[];
};

/**
 * What one posted sale earns. Lines whose class does not earn are left out. When credit earns
 * only once paid, the eligible amount earns in the share of the bill paid now; the credit share
 * earns when a customer payment finishes paying the sale (`paidCreditCents`).
 */
export function saleEarning(input: {
  lines: readonly EarningLineInput[];
  program: EarningSwitches & EarnRate & { creditEarnsWhenPaid: boolean };
  grandTotal: number | string | { toString(): string };
  creditTotal: number | string | { toString(): string };
  /** The share paid with points. It never earns: points don't buy more points. */
  pointsTotal?: number | string | { toString(): string };
  multiplier: number | string | { toString(): string };
}): SaleEarning {
  const byKey = new Map<string, EarningBasisLine>();
  for (const line of input.lines) {
    if (!itemClassEarns(line.itemClass, input.program)) continue;
    const cents = Math.max(0, toCents(line.lineTotal) - toCents(line.taxAmount));
    const key = `${line.productId}:${line.batchId}`;
    const found = byKey.get(key);
    if (found) {
      found.qty += line.qty;
      found.eligibleCents += cents;
    } else {
      byKey.set(key, { productId: line.productId, batchId: line.batchId, qty: line.qty, eligibleCents: cents });
    }
  }
  const lines = [...byKey.values()].filter((line) => line.eligibleCents > 0);
  const eligibleCents = lines.reduce((sum, line) => sum + line.eligibleCents, 0);
  const grandCents = toCents(input.grandTotal);
  const creditCents = input.program.creditEarnsWhenPaid ? Math.max(0, toCents(input.creditTotal)) : 0;
  const pointsCents = Math.max(0, toCents(input.pointsTotal ?? 0));
  const unearnedCents = Math.min(creditCents + pointsCents, Math.max(0, grandCents));
  const earningCents =
    unearnedCents > 0 && grandCents > 0
      ? Math.floor((eligibleCents * (grandCents - unearnedCents)) / grandCents)
      : eligibleCents;
  return {
    eligibleCents,
    earningCents,
    points: pointsForSpend(earningCents / 100, input.program, input.multiplier),
    lines,
  };
}

/**
 * The eligible value of a credit sale once its credit share is paid, worked from what was stored
 * at the sale: `fullCents` is what it would have earned paid in full (the points share still
 * never earns) and `baseCents` what it earned with the credit share held back. The difference is
 * what a payment that finishes paying the sale earns on.
 */
export function paidCreditCents(input: {
  eligibleCents: number;
  grandTotal: number | string | { toString(): string };
  creditTotal: number | string | { toString(): string };
  pointsTotal: number | string | { toString(): string };
}): { fullCents: number; baseCents: number } {
  const grandCents = toCents(input.grandTotal);
  const share = (unpaidCents: number) => {
    const held = Math.min(Math.max(0, unpaidCents), Math.max(0, grandCents));
    return held > 0 && grandCents > 0
      ? Math.floor((input.eligibleCents * (grandCents - held)) / grandCents)
      : input.eligibleCents;
  };
  const pointsCents = Math.max(0, toCents(input.pointsTotal));
  return {
    fullCents: share(pointsCents),
    baseCents: share(pointsCents + Math.max(0, toCents(input.creditTotal))),
  };
}

/**
 * Eligible value returned by a refund of these lines: each line's eligible value per unit as
 * sold, times the units coming back. Lines that did not earn return nothing.
 */
export function refundedEligibleCents(
  basis: readonly EarningBasisLine[],
  refunded: ReadonlyArray<{ productId: string; batchId: string; qty: number }>,
): number {
  const byKey = new Map(basis.map((line) => [`${line.productId}:${line.batchId}`, line]));
  let cents = 0;
  for (const line of refunded) {
    const sold = byKey.get(`${line.productId}:${line.batchId}`);
    if (!sold || sold.qty <= 0) continue;
    cents += Math.round((sold.eligibleCents * Math.min(line.qty, sold.qty)) / sold.qty);
  }
  return cents;
}

/**
 * How many more points a refund takes back. Worked on the running total, so several part
 * refunds take back the same as one refund of everything: the share of the earned points that
 * the eligible value returned so far stands for, rounded down, and all of them once nothing is
 * left.
 */
export function pointsToTakeBack(input: {
  earnedPoints: number;
  reversedPoints: number;
  eligibleCents: number;
  refundedCentsAfter: number;
  wholeSaleReturned: boolean;
}): number {
  const { earnedPoints, reversedPoints, eligibleCents } = input;
  if (earnedPoints <= 0) return 0;
  const target =
    input.wholeSaleReturned || eligibleCents <= 0 || input.refundedCentsAfter >= eligibleCents
      ? earnedPoints
      : Math.floor((earnedPoints * Math.max(0, input.refundedCentsAfter)) / eligibleCents);
  return Math.max(0, Math.min(earnedPoints, target) - reversedPoints);
}

/** The tier one step below `current`, or null at the bottom. */
export function tierBelow<T extends { rank: number }>(tiers: readonly T[], current: T): T | null {
  const lower = tiers.filter((tier) => tier.rank < current.rank).sort((a, b) => b.rank - a.rank);
  return lower[0] ?? null;
}

/** `months` calendar months after `from`, the same way points expire. */
export function addMonths(from: Date, months: number): Date {
  return expiryFor(from, months);
}

/**
 * C1 #397: a mobile number reduced to the digits that identify it, however it was typed:
 * "077 123 4521", "0771234521" and "+94 77 123 4521" all give "771234521". Matches the way the
 * sales search compares phones (`phoneSearchDigits`).
 */
export function mobileKey(value: string): string {
  let digits = value.replace(/\D/g, "").replace(/^0+/, "");
  if (digits.startsWith("94") && digits.length >= 11) digits = digits.slice(2);
  return digits.replace(/^0+/, "");
}

/**
 * C1 #397: the member discount on one retail line, in cents: `percent` of the line before any
 * discount, rounded half up to the cent, and never more than what the cashier's own discount
 * left of the line. The counter works it out the same way, so the totals it shows are the ones
 * the server books.
 */
export function memberDiscountCents(grossCents: number, percent: number | string | { toString(): string }, otherDiscountCents = 0): number {
  const hundredths = toHundredths(percent);
  if (grossCents <= 0 || hundredths <= 0) return 0;
  const discount = Math.round((grossCents * hundredths) / 10_000);
  return Math.max(0, Math.min(discount, grossCents - Math.max(0, otherDiscountCents)));
}
