import { DISPLAY_LOCALE, type LoyaltySettings, type LoyaltySettingsInput } from "@pharmaceylon/shared";

/**
 * C1 #397: Settings › Rewards as a form. Numbers are kept as typed text while editing,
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
    qualifyingSpend: below ? String((Number(below.qualifyingSpend) || 0) + 1) : "0",
    minVisits: below?.minVisits ?? "0",
    earnMultiplier: below?.earnMultiplier ?? "1",
    memberDiscountPercent: "0",
    freeDelivery: false,
    priority: false,
  };
}

type ValueKey = Exclude<keyof LoyaltyDraft, "tiers">;

/** How a value reads in the Save bar: its unit goes before or after the number. */
const PROGRAM_LABELS: Array<{ key: ValueKey; label: string; unit?: string }> = [
  { key: "pointsPerSpendUnit", label: "points earned" },
  { key: "spendUnit", label: "spend per points", unit: "LKR" },
  { key: "pointValue", label: "point value", unit: "LKR" },
  { key: "earnRetail", label: "retail items" },
  { key: "earnOtc", label: "pharmacy medicines" },
  { key: "earnPrescriptionOnly", label: "prescription medicines" },
  { key: "earnControlled", label: "controlled medicines" },
  { key: "creditEarnsWhenPaid", label: "credit sales earn once paid" },
  { key: "expiryMonths", label: "points expire after", unit: "months" },
  { key: "minRedeemPoints", label: "fewest points at a time" },
  { key: "maxRedeemPercent", label: "most of one bill", unit: "%" },
  { key: "smsCodeLength", label: "code length", unit: "digits" },
  { key: "smsCodeMinutes", label: "code works for", unit: "minutes" },
  { key: "smsCodeMaxAttempts", label: "wrong tries" },
];

const TIER_LABELS: Array<{ key: Exclude<keyof TierDraft, "name">; label: string; unit?: string }> = [
  { key: "qualifyingSpend", label: "spend", unit: "LKR" },
  { key: "minVisits", label: "visits" },
  { key: "earnMultiplier", label: "points rate", unit: "x" },
  { key: "memberDiscountPercent", label: "discount", unit: "%" },
  { key: "freeDelivery", label: "free delivery" },
  { key: "priority", label: "refill priority" },
];

/** "0% to 5%", "LKR 25,000 to LKR 30,000", or "on" and "off" for a switch. */
function fromTo(before: string | boolean, after: string | boolean, unit?: string): string {
  if (typeof after === "boolean") return after ? "on" : "off";
  const show = (raw: string | boolean) => {
    const text = String(raw).trim();
    if (text === "") return "empty";
    const amount = groupDigits(text);
    if (!unit) return amount;
    if (unit === "LKR") return `LKR ${amount}`;
    return unit === "%" || unit === "x" ? `${amount}${unit}` : `${amount} ${unit}`;
  };
  return `${show(before)} to ${show(after)}`;
}

/** "25000" as "25,000"; anything that isn't a plain number stays as it was typed. */
export function groupDigits(raw: string): string {
  const match = /^(\d+)(\.\d*)?$/.exec(raw.trim());
  if (!match) return raw;
  return `${match[1]!.replace(/\B(?=(\d{3})+$)/g, ",")}${match[2] ?? ""}`;
}

/**
 * "25,000" as "25000". A comma that doesn't group thousands stays: "2,5" is someone's decimal,
 * and taking the comma out would make it 25.
 */
export function ungroupDigits(raw: string): string {
  return /^\d{1,3}(,\d{3})+(\.\d*)?$/.test(raw.trim()) ? raw.trim().replace(/,/g, "") : raw;
}

/** What differs from what is saved, in the words the Save bar shows. */
export function loyaltyChanges(saved: LoyaltyDraft, draft: LoyaltyDraft): string[] {
  const out: string[] = [];
  if (saved.enabled !== draft.enabled) out.push(`rewards programme ${draft.enabled ? "on" : "off"}`);
  draft.tiers.forEach((tier, i) => {
    const name = tier.name.trim() || `tier ${i + 1}`;
    const before = saved.tiers[i];
    if (!before) {
      out.push(`${name} added`);
      return;
    }
    if (before.name !== tier.name) out.push(`${before.name} renamed${tier.name.trim() ? ` ${tier.name.trim()}` : ""}`);
    for (const { key, label, unit } of TIER_LABELS) {
      if (before[key] !== tier[key]) out.push(`${name} ${label} ${fromTo(before[key], tier[key], unit)}`);
    }
  });
  for (const tier of saved.tiers.slice(draft.tiers.length)) out.push(`${tier.name} removed`);
  for (const { key, label, unit } of PROGRAM_LABELS) {
    if (saved[key] !== draft[key]) out.push(`${label} ${fromTo(saved[key], draft[key], unit)}`);
  }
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
    pointValue: decimal(d.pointValue, "What one point is worth", 0.01, 10_000),
    expiryMonths: whole(d.expiryMonths, "Points expire after", 1, 60),
    minRedeemPoints: whole(d.minRedeemPoints, "Fewest points at a time", 1, 1_000_000),
    maxRedeemPercent: whole(d.maxRedeemPercent, "Most of one bill", 1, 100),
    smsCodeLength: whole(d.smsCodeLength, "Code length", 4, 8),
    smsCodeMinutes: whole(d.smsCodeMinutes, "Code works for", 1, 30),
    smsCodeMaxAttempts: whole(d.smsCodeMaxAttempts, "Wrong tries allowed", 1, 10),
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

/** "1 point for every LKR 100, which is 1% back in the Member tier." above the earning rows. */
export function earnRateLine(d: LoyaltyDraft): string | null {
  const points = Number(d.pointsPerSpendUnit);
  const unit = Number(d.spendUnit);
  const value = Number(d.pointValue);
  const rate = Number(d.tiers[0]?.earnMultiplier ?? "1");
  if (!(points > 0) || !(unit > 0) || !(value > 0) || !(rate > 0)) return null;
  const percent = Math.round(((points * value * rate) / unit) * 10000) / 100;
  const tier = d.tiers[0]?.name.trim();
  return `${points.toLocaleString(DISPLAY_LOCALE)} ${points === 1 ? "point" : "points"} for every LKR ${unit.toLocaleString(DISPLAY_LOCALE)}, which is ${percent}% back in the ${tier || "first"} tier.`;
}
