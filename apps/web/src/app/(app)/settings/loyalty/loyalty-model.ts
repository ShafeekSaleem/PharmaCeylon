import { DISPLAY_LOCALE, type LoyaltySettings, type LoyaltySettingsInput } from "@pharmaceylon/shared";

/**
 * C1 #397: Settings › Customer loyalty as a form. Numbers are kept as typed text while editing,
 * so a half-typed value doesn't jump; `toLoyaltyInput` checks them against the same limits the
 * API holds and says what is wrong in words.
 */
export type TierDraft = {
  name: string;
  qualifyingSpend: string;
  minVisits: string;
  earnMultiplier: string;
  memberDiscountPercent: string;
  freeDelivery: boolean;
  priority: boolean;
};

export type LoyaltyDraft = {
  enabled: boolean;
  pointsPerSpendUnit: string;
  spendUnit: string;
  pointValue: string;
  expiryMonths: string;
  minRedeemPoints: string;
  maxRedeemPercent: string;
  earnRetail: boolean;
  earnOtc: boolean;
  earnPrescriptionOnly: boolean;
  earnControlled: boolean;
  creditEarnsWhenPaid: boolean;
  smsCodeLength: string;
  /** Minutes on the form; the API keeps seconds. */
  smsCodeMinutes: string;
  smsCodeMaxAttempts: string;
  tiers: TierDraft[];
};

export const MAX_TIERS = 6;

const num = (value: string | number) => String(Number(value));

export function draftFrom(s: LoyaltySettings): LoyaltyDraft {
  return {
    enabled: s.enabled,
    pointsPerSpendUnit: String(s.pointsPerSpendUnit),
    spendUnit: num(s.spendUnit),
    pointValue: num(s.pointValue),
    expiryMonths: String(s.expiryMonths),
    minRedeemPoints: String(s.minRedeemPoints),
    maxRedeemPercent: String(s.maxRedeemPercent),
    earnRetail: s.earnRetail,
    earnOtc: s.earnOtc,
    earnPrescriptionOnly: s.earnPrescriptionOnly,
    earnControlled: s.earnControlled,
    creditEarnsWhenPaid: s.creditEarnsWhenPaid,
    smsCodeLength: String(s.smsCodeLength),
    smsCodeMinutes: num(s.smsCodeTtlSeconds / 60),
    smsCodeMaxAttempts: String(s.smsCodeMaxAttempts),
    tiers: s.tiers
      .slice()
      .sort((a, b) => a.rank - b.rank)
      .map((t) => ({
        name: t.name,
        qualifyingSpend: num(t.qualifyingSpend),
        minVisits: String(t.minVisits),
        earnMultiplier: num(t.earnMultiplier),
        memberDiscountPercent: num(t.memberDiscountPercent),
        freeDelivery: t.freeDelivery,
        priority: t.priority,
      })),
  };
}

export function newTier(below: TierDraft | undefined): TierDraft {
  return {
    name: "",
    qualifyingSpend: below ? String(Number(below.qualifyingSpend || 0) + 1) : "0",
    minVisits: below?.minVisits ?? "0",
    earnMultiplier: below?.earnMultiplier ?? "1",
    memberDiscountPercent: "0",
    freeDelivery: false,
    priority: false,
  };
}

const PROGRAM_LABELS: Array<[keyof Omit<LoyaltyDraft, "tiers">, string]> = [
  ["enabled", "programme on or off"],
  ["pointsPerSpendUnit", "points earned"],
  ["spendUnit", "spend per points"],
  ["pointValue", "point value"],
  ["expiryMonths", "points expiry"],
  ["minRedeemPoints", "smallest redemption"],
  ["maxRedeemPercent", "most of a bill"],
  ["earnRetail", "retail items earn"],
  ["earnOtc", "pharmacy medicines earn"],
  ["earnPrescriptionOnly", "prescription medicines earn"],
  ["earnControlled", "controlled medicines earn"],
  ["creditEarnsWhenPaid", "credit sales"],
  ["smsCodeLength", "code length"],
  ["smsCodeMinutes", "code life"],
  ["smsCodeMaxAttempts", "code tries"],
];

/** What differs from what is saved, in the words the Save bar shows. */
export function loyaltyChanges(saved: LoyaltyDraft, draft: LoyaltyDraft): string[] {
  const out: string[] = [];
  for (const [key, label] of PROGRAM_LABELS) {
    if (saved[key] !== draft[key]) out.push(label);
  }
  if (saved.tiers.length !== draft.tiers.length) {
    out.push(draft.tiers.length > saved.tiers.length ? "tier added" : "tier removed");
  }
  draft.tiers.forEach((tier, i) => {
    const before = saved.tiers[i];
    if (before && JSON.stringify(before) !== JSON.stringify(tier)) out.push(`${tier.name.trim() || `tier ${i + 1}`} tier`);
  });
  return out;
}

type Check = { problem: string } | { value: number };

function whole(raw: string, label: string, min: number, max: number): Check {
  const n = Number(raw);
  if (raw.trim() === "" || !Number.isInteger(n)) return { problem: `${label} must be a whole number.` };
  if (n < min || n > max) return { problem: `${label} must be from ${min.toLocaleString(DISPLAY_LOCALE)} to ${max.toLocaleString(DISPLAY_LOCALE)}.` };
  return { value: n };
}

function decimal(raw: string, label: string, min: number, max: number): Check {
  const n = Number(raw);
  if (raw.trim() === "" || !Number.isFinite(n)) return { problem: `${label} must be a number.` };
  if (Math.abs(Math.round(n * 100) - n * 100) > 1e-6) {
    return { problem: `${label} can have at most two decimal places.` };
  }
  if (n < min || n > max) return { problem: `${label} must be from ${min.toLocaleString(DISPLAY_LOCALE)} to ${max.toLocaleString(DISPLAY_LOCALE)}.` };
  return { value: Math.round(n * 100) / 100 };
}

/** The body for `PUT /loyalty/settings`, or the first thing that needs fixing. */
export function toLoyaltyInput(d: LoyaltyDraft): { input: LoyaltySettingsInput } | { problem: string } {
  const checks: Record<string, Check> = {
    pointsPerSpendUnit: whole(d.pointsPerSpendUnit, "Points earned", 1, 1000),
    spendUnit: decimal(d.spendUnit, "Spend per points", 1, 1_000_000),
    pointValue: decimal(d.pointValue, "Point value", 0.01, 10_000),
    expiryMonths: whole(d.expiryMonths, "Points expiry", 1, 60),
    minRedeemPoints: whole(d.minRedeemPoints, "Smallest redemption", 1, 1_000_000),
    maxRedeemPercent: whole(d.maxRedeemPercent, "Most of a bill", 1, 100),
    smsCodeLength: whole(d.smsCodeLength, "Code length", 4, 8),
    smsCodeMinutes: whole(d.smsCodeMinutes, "Code life", 1, 30),
    smsCodeMaxAttempts: whole(d.smsCodeMaxAttempts, "Code tries", 1, 10),
  };
  for (const check of Object.values(checks)) if ("problem" in check) return check;
  const v = (key: string) => (checks[key] as { value: number }).value;

  if (d.tiers.length < 1 || d.tiers.length > MAX_TIERS) return { problem: `Keep between one and ${MAX_TIERS} tiers.` };
  const tiers: LoyaltySettingsInput["tiers"] = [];
  const names = new Set<string>();
  for (const [rank, t] of d.tiers.entries()) {
    const name = t.name.trim();
    if (!name) return { problem: `Tier ${rank + 1} needs a name.` };
    if (name.length > 40) return { problem: `${name} is longer than 40 characters.` };
    if (names.has(name.toLowerCase())) return { problem: `Two tiers are called ${name}.` };
    names.add(name.toLowerCase());
    const spend = decimal(t.qualifyingSpend, `${name}'s spend`, 0, 100_000_000);
    const visits = whole(t.minVisits, `${name}'s visits`, 0, 366);
    const rate = decimal(t.earnMultiplier, `${name}'s points rate`, 0.01, 10);
    const discount = decimal(t.memberDiscountPercent, `${name}'s discount`, 0, 100);
    for (const check of [spend, visits, rate, discount]) if ("problem" in check) return check;
    const row = {
      name,
      qualifyingSpend: (spend as { value: number }).value,
      minVisits: (visits as { value: number }).value,
      earnMultiplier: (rate as { value: number }).value,
      memberDiscountPercent: (discount as { value: number }).value,
      freeDelivery: t.freeDelivery,
      priority: t.priority,
    };
    const below = tiers[rank - 1];
    if (rank === 0 && (row.qualifyingSpend !== 0 || row.minVisits !== 0)) {
      return { problem: `${name} is the tier every member starts in, so it needs no spend or visits.` };
    }
    if (below && row.qualifyingSpend <= below.qualifyingSpend) return { problem: `${name} needs more spend than ${below.name}.` };
    if (below && row.minVisits < below.minVisits) return { problem: `${name} can't need fewer visits than ${below.name}.` };
    tiers.push(row);
  }

  return {
    input: {
      enabled: d.enabled,
      pointsPerSpendUnit: v("pointsPerSpendUnit"),
      spendUnit: v("spendUnit"),
      pointValue: v("pointValue"),
      expiryMonths: v("expiryMonths"),
      minRedeemPoints: v("minRedeemPoints"),
      maxRedeemPercent: v("maxRedeemPercent"),
      earnRetail: d.earnRetail,
      earnOtc: d.earnOtc,
      earnPrescriptionOnly: d.earnPrescriptionOnly,
      earnControlled: d.earnControlled,
      creditEarnsWhenPaid: d.creditEarnsWhenPaid,
      smsCodeLength: v("smsCodeLength"),
      smsCodeTtlSeconds: v("smsCodeMinutes") * 60,
      smsCodeMaxAttempts: v("smsCodeMaxAttempts"),
      tiers,
    },
  };
}

/** "1 point for every LKR 100 = 1% back" for the earning row's hint. */
export function earnRateLine(d: LoyaltyDraft): string | null {
  const points = Number(d.pointsPerSpendUnit);
  const unit = Number(d.spendUnit);
  const value = Number(d.pointValue);
  if (!(points > 0) || !(unit > 0) || !(value > 0)) return null;
  const percent = Math.round(((points * value) / unit) * 10000) / 100;
  return `${points.toLocaleString(DISPLAY_LOCALE)} ${points === 1 ? "point" : "points"} for every LKR ${unit.toLocaleString(DISPLAY_LOCALE)}, worth ${percent}% back at the first tier`;
}
