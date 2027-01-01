import { DISPLAY_LOCALE, type LoyaltyLedgerKindName, type LoyaltyReport, type LoyaltyTierChangeReasonName } from "@pharmaceylon/shared";

/**
 * C1 #397: words and numbers for loyalty on the web. Tiers are named by the pharmacy, so a badge
 * takes its colour from the tier's rank: the first tier is grey, then silver, gold, and every
 * tier from the fourth up is platinum.
 */
export type TierTone = 1 | 2 | 3 | 4;

export function tierTone(rank: number): TierTone {
  return Math.min(Math.max(Math.trunc(rank), 0), 3) + 1 as TierTone;
}

export function formatPoints(points: number): string {
  return `${points.toLocaleString(DISPLAY_LOCALE)} pts`;
}

/** Members' share of sales in a loyalty report, as a whole percent; null with no sales. */
export function memberSharePercent(share: LoyaltyReport["salesShare"]): number | null {
  const all = Number(share.allSales);
  if (!(all > 0)) return null;
  return Math.round((Number(share.memberSales) / all) * 100);
}

/** A plain count of members or sales: "1,234". */
export function formatCount(count: number): string {
  return count.toLocaleString(DISPLAY_LOCALE);
}

/** "+87" or "−1,500" for a ledger row; the minus is a real minus sign. */
export function signedPoints(points: number): string {
  const n = Math.abs(points).toLocaleString(DISPLAY_LOCALE);
  return points < 0 ? `−${n}` : `+${n}`;
}

export const LEDGER_KIND_LABELS: Record<LoyaltyLedgerKindName, string> = {
  earn: "Earned",
  redeem: "Used",
  earn_reversal: "Taken back",
  redeem_reversal: "Given back",
  expire: "Expired",
  adjust: "Adjusted",
};

export const TIER_CHANGE_LABELS: Record<LoyaltyTierChangeReasonName, string> = {
  enrolled: "Joined",
  upgrade: "Moved up",
  downgrade: "Moved down",
  refund_undo: "Undone by a refund",
  override: "Set by the owner",
  override_ended: "Owner's tier ended",
  left: "Left rewards",
};

/** How far a member is to the next tier by spend, 0 to 100. */
export function progressPercent(spend: string, spendLeft: string): number {
  const done = Number(spend);
  const left = Number(spendLeft);
  if (!(done >= 0) || !(left >= 0)) return 0;
  if (left === 0) return 100;
  return Math.max(0, Math.min(100, Math.floor((done / (done + left)) * 100)));
}

type Perks = {
  earnMultiplier: string;
  memberDiscountPercent: string;
  freeDelivery: boolean;
  priority: boolean;
};

export type PerkKey = "discount" | "delivery" | "points" | "priority";

/** Every perk a tier can carry and what this member gets of it, included or not. */
export function perkList(perks: Perks): { key: PerkKey; label: string; value: string; included: boolean }[] {
  const discount = Number(perks.memberDiscountPercent);
  const rate = Number(perks.earnMultiplier);
  return [
    {
      key: "discount",
      label: "Discount",
      value: discount > 0 ? `${trimNumber(discount)}% off retail items` : "None",
      included: discount > 0,
    },
    {
      key: "delivery",
      label: "Delivery",
      value: perks.freeDelivery ? "Free" : "Usual charge",
      included: perks.freeDelivery,
    },
    {
      key: "points",
      label: "Points",
      value: rate === 1 ? "Usual rate" : `Earns ${trimNumber(rate)}x`,
      included: rate !== 1,
    },
    {
      key: "priority",
      label: "At the counter",
      value: perks.priority ? "Priority" : "Usual queue",
      included: perks.priority,
    },
  ];
}

/** Only the perks they have, in words: "Free delivery", "5% off retail items". */
export function perksLine(perks: Perks): string[] {
  const out: string[] = [];
  if (perks.freeDelivery) out.push("Free delivery");
  const discount = Number(perks.memberDiscountPercent);
  if (discount > 0) out.push(`${trimNumber(discount)}% off retail items`);
  if (perks.priority) out.push("Priority at the counter");
  const rate = Number(perks.earnMultiplier);
  if (rate !== 1) out.push(`Earns ${trimNumber(rate)}x points`);
  return out;
}

/**
 * What `next` gives beyond `now`, in words. Compared by value: a tier set by hand can already give
 * more than the next one they'd reach by spending, which then adds nothing.
 */
export function perksGained(now: Perks, next: Perks): string[] {
  const more = (a: string, b: string, none: string) => (Number(b) > Number(a) ? b : none);
  return perksLine({
    freeDelivery: next.freeDelivery && !now.freeDelivery,
    priority: next.priority && !now.priority,
    memberDiscountPercent: more(now.memberDiscountPercent, next.memberDiscountPercent, "0"),
    earnMultiplier: more(now.earnMultiplier, next.earnMultiplier, "1"),
  });
}

function trimNumber(n: number): string {
  return String(Number(n.toFixed(2)));
}
