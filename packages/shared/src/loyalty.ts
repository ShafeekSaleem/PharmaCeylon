/**
 * C1 #397: customer loyalty, shared by the API, the web customer page and the counter.
 * Money is a string with two decimals, as elsewhere in the API; points are whole numbers.
 */

/** The wording a customer agrees to at enrolment, decided 11 Dec 2026 (#397). */
export const LOYALTY_CONSENT_TEXT =
  "I agree to join the PharmaCeylon rewards programme. My mobile number and purchases will be used to give me points and member benefits, and I can leave at any time.";

export type LoyaltyLedgerKindName =
  | "earn"
  | "redeem"
  | "earn_reversal"
  | "redeem_reversal"
  | "expire"
  | "adjust";

export type LoyaltyTierView = {
  id: string;
  rank: number;
  name: string;
  qualifyingSpend: string;
  minVisits: number;
  earnMultiplier: string;
  memberDiscountPercent: string;
  freeDelivery: boolean;
  priority: boolean;
};

/** Settings › Rewards. `GET` and `PUT /loyalty/settings`. */
export type LoyaltySettings = {
  enabled: boolean;
  pointsPerSpendUnit: number;
  spendUnit: string;
  pointValue: string;
  expiryMonths: number;
  minRedeemPoints: number;
  maxRedeemPercent: number;
  earnRetail: boolean;
  earnOtc: boolean;
  earnPrescriptionOnly: boolean;
  earnControlled: boolean;
  creditEarnsWhenPaid: boolean;
  smsCodeLength: number;
  smsCodeTtlSeconds: number;
  smsCodeMaxAttempts: number;
  /** Which SMS provider sends redemption codes; null until one is set up, and no redeeming then. */
  smsProvider: string | null;
  updatedAt: string | null;
  tiers: LoyaltyTierView[];
  consentText: string;
};

/** The body of `PUT /loyalty/settings`: every field, tiers in rank order from 0. Money as numbers. */
export type LoyaltySettingsInput = {
  enabled: boolean;
  pointsPerSpendUnit: number;
  spendUnit: number;
  pointValue: number;
  expiryMonths: number;
  minRedeemPoints: number;
  maxRedeemPercent: number;
  earnRetail: boolean;
  earnOtc: boolean;
  earnPrescriptionOnly: boolean;
  earnControlled: boolean;
  creditEarnsWhenPaid: boolean;
  smsCodeLength: number;
  smsCodeTtlSeconds: number;
  smsCodeMaxAttempts: number;
  tiers: Array<{
    name: string;
    qualifyingSpend: number;
    minVisits: number;
    earnMultiplier: number;
    memberDiscountPercent: number;
    freeDelivery: boolean;
    priority: boolean;
  }>;
};

export type LoyaltyTierRef = { id: string; name: string; rank: number };

export type LoyaltyMemberSummary = {
  memberId: string;
  customerId: string;
  status: "active" | "left";
  enrolledAt: string;
  consentAt: string;
  leftAt: string | null;
  /** The tier in force: the owner's hand-set tier while it lasts, otherwise the one reached. */
  tier: LoyaltyTierRef | null;
  /** The tier reached by spend and visits, which an override sits on top of. */
  reachedTier: LoyaltyTierRef | null;
  tierSince: string | null;
  tierHeldUntil: string | null;
  override: { tier: LoyaltyTierRef; reason: string; until: string | null } | null;
  perks: { earnMultiplier: string; memberDiscountPercent: string; freeDelivery: boolean; priority: boolean } | null;
  pointsBalance: number;
  /** What the balance is worth when spent, in LKR. */
  pointsValue: string;
  /** Points that expire in the next 30 days, and the first date they do. */
  expiringSoon: { points: number; firstOn: string } | null;
  /** The last 12 months: eligible spend net of refunds, days with a sale, and the average sale. */
  qualifyingSpend: string;
  qualifyingVisits: number;
  averageBasket: string | null;
  nextTier: { tier: LoyaltyTierRef; spendLeft: string; visitsLeft: number } | null;
  /** The consent record: the wording agreed to, who took it and where. Read only. */
  consent?: { text: string; takenBy: { id: string; fullName: string } | null; branch: { id: string; name: string } | null };
};

/** `GET /customers/:id/loyalty`. `member` is null for a customer who never joined. */
export type CustomerLoyaltyResponse = {
  programEnabled: boolean;
  consentText: string;
  hasMobile: boolean;
  member: LoyaltyMemberSummary | null;
  /** True when the credit share of a sale earns points only once it is paid (said above the customer page's credit sales). */
  creditEarnsWhenPaid?: boolean;
  /** The rules the counter needs to offer points as payment. */
  program?: LoyaltyCounterRules;
};

/** What a counter needs to know before it offers to spend points. */
export type LoyaltyCounterRules = {
  /** What one point is worth when spent, LKR. */
  pointValue: string;
  minRedeemPoints: number;
  /** The most of a bill points may pay, as a percent. */
  maxRedeemPercent: number;
  /** False until an SMS provider is set up; no codes go out and points can't be spent. */
  smsReady: boolean;
  /** Digits in the texted code, and how many minutes it works for. */
  codeLength?: number;
  codeMinutes?: number;
  /** What joining gets them, told at sign-up: points for each amount spent (LKR), and the tiers. */
  pointsPerSpendUnit?: number;
  spendUnit?: string;
  tiers?: LoyaltyCounterTier[];
};

/** A tier's perks as the counter tells them at sign-up, lowest tier first. */
export type LoyaltyCounterTier = LoyaltyTierRef & {
  memberDiscountPercent: string;
  freeDelivery: boolean;
  priority: boolean;
};

export type LoyaltyLedgerItem = {
  id: string;
  kind: LoyaltyLedgerKindName;
  points: number;
  remainingPoints: number | null;
  occurredAt: string;
  expiresAt: string | null;
  sale: { id: string; invoiceNo: string } | null;
  branch: { id: string; name: string } | null;
  actor: { id: string; fullName: string } | null;
  reason: string | null;
};

export type LoyaltyLedgerPage = { items: LoyaltyLedgerItem[]; total: number; page: number; pageSize: number };

/** Why a member's tier changed, as stored in tier history. */
export type LoyaltyTierChangeReasonName =
  | "enrolled"
  | "upgrade"
  | "downgrade"
  | "refund_undo"
  | "override"
  | "override_ended"
  | "left";

/** `GET /customers/:id/loyalty/tier-history`: newest first, at most 50. */
export type LoyaltyTierChangeItem = {
  id: string;
  occurredAt: string;
  from: LoyaltyTierRef | null;
  to: LoyaltyTierRef | null;
  reason: LoyaltyTierChangeReasonName;
  note: string | null;
  sale: { id: string; invoiceNo: string } | null;
  actor: { id: string; fullName: string } | null;
};

/** The customer directory's loyalty filter: `members`, one tier's id, or one of the follow-up lists below. */
export const LOYALTY_DIRECTORY_MEMBERS = "members";
/** Members within reach of the next tier up (see `LOYALTY_CLOSE_SHARE` and `LOYALTY_CLOSE_VISITS`). */
export const LOYALTY_DIRECTORY_CLOSE = "close";
/** Members with no sale in `LOYALTY_LAPSING_DAYS` days. */
export const LOYALTY_DIRECTORY_LAPSING = "lapsing";
/** Members with points that expire within `LOYALTY_EXPIRING_DAYS` days. */
export const LOYALTY_DIRECTORY_EXPIRING = "expiring";
/** "Close to next tier": 12-month spend at least this share of the next tier's threshold... */
export const LOYALTY_CLOSE_SHARE = 0.8;
/** ...and no more than this many visits short of its minimum. */
export const LOYALTY_CLOSE_VISITS = 1;
/** A member with no sale in this many days is lapsing (the directory chip and the loyalty report). */
export const LOYALTY_LAPSING_DAYS = 90;
/** Points that expire within this many days count as expiring soon. */
export const LOYALTY_EXPIRING_DAYS = 30;

/** `GET /loyalty/members?customerIds=`: the tier column on the customer directory. */
export type LoyaltyMemberBadge = {
  customerId: string;
  status: "active" | "left";
  tier: LoyaltyTierRef | null;
  pointsBalance: number;
  priority: boolean;
  /** Eligible spend over the last 12 months, for the directory's 12-month spend column. */
  qualifyingSpend: string;
};

/** `GET /loyalty/members/counts`: active members in all and by the tier in force. A tier nobody is in is left out. */
export type LoyaltyMemberCounts = {
  members: number;
  byTier: Array<{ tierId: string; members: number }>;
};

/** `GET /loyalty/report?from=&to=`. Counts are for the period; `outstanding` is as of now. */
export type LoyaltyReport = {
  from: string;
  to: string;
  members: { active: number; joined: number; left: number };
  byTier: Array<{ tier: LoyaltyTierRef; members: number }>;
  points: { earned: number; redeemed: number; expired: number; reversed: number; adjusted: number };
  outstanding: { points: number; value: string };
  memberSales: { count: number; eligibleSpend: string };
  /** C1 #397 phase 6: points by calendar month in the pharmacy's time zone, the six months
   *  ending with the period's last day, oldest first. `month` is `YYYY-MM`. */
  byMonth: Array<{ month: string; earned: number; used: number; expired: number }>;
  /** Tier moves in the period (joining excluded): the counts, and the 20 newest. */
  tierMovements: {
    up: number;
    down: number;
    items: Array<{
      customerId: string;
      customerName: string;
      from: LoyaltyTierRef | null;
      to: LoyaltyTierRef | null;
      direction: "up" | "down";
      reason: LoyaltyTierChangeReasonName;
      note: string | null;
      occurredAt: string;
    }>;
  };
  /** Sales in the period that weren't voided: all of them, and those to members. */
  salesShare: { allSales: string; memberSales: string };
  /** Average sale in the period: walk-ins (`tier` null, `walkIn` true) and members by tier now. */
  basketByTier: Array<{ tier: LoyaltyTierRef | null; walkIn: boolean; sales: number; average: string }>;
  /** Points earned and spent in the period, by the branch where it happened. */
  byBranch: Array<{ branch: { id: string; name: string } | null; earned: number; used: number }>;
  /** As of now: active members with no sale in 90 days, by the branch of their last sale (or where
   *  they joined). */
  lapsing: { days: number; total: number; byBranch: Array<{ branch: { id: string; name: string } | null; members: number }> };
  /** As of now: members with points that expire within 30 days. */
  expiringSoon: { days: number; members: number; points: number };
};

/**
 * C1 #397 phase 3b: a one-time code sent to the member's mobile before points are spent. The
 * code itself never comes back from the API; the counter shows where it went and for how long.
 */
export type LoyaltyRedemptionCodeView = {
  codeId: string;
  /** The most points the customer agreed to spend with it. */
  points: number;
  /** What those points are worth, LKR, as a decimal string. */
  value: string;
  /** The last digits of the number it went to, e.g. "••• 4567". */
  sentTo: string;
  expiresAt: string;
  verified: boolean;
  attemptsLeft: number;
  /** Once checked: when it stops being good for a sale. */
  useBy: string | null;
};

/** Error codes the counter shows a message for when spending points. */
export const LOYALTY_REDEMPTION_ERRORS = [
  "LOYALTY_SMS_NOT_SET_UP",
  "LOYALTY_SMS_FAILED",
  "LOYALTY_CODE_RATE_LIMIT",
  "LOYALTY_CODE_WRONG",
  "LOYALTY_CODE_LOCKED",
  "LOYALTY_CODE_EXPIRED",
  "LOYALTY_CODE_USED",
  "LOYALTY_CODE_NOT_VERIFIED",
  "LOYALTY_CODE_OTHER_CUSTOMER",
  "LOYALTY_CODE_OTHER_COUNTER",
  "LOYALTY_COUNTER_ONLY",
  "LOYALTY_POINTS_AMOUNT",
  "LOYALTY_POINTS_OVER_CODE",
  "LOYALTY_REDEEM_LIMIT",
  "LOYALTY_REFUND_METHOD",
] as const;
export type LoyaltyRedemptionError = (typeof LOYALTY_REDEMPTION_ERRORS)[number];

/**
 * C1 #397 phase 6: the rewards box on a member's printed receipt, from checkout. Only when the
 * pharmacy prints rewards points on receipts, the programme is on and the customer is a
 * member. `mobile` is masked ("077***4521"); `balance` is the member's balance after the sale.
 * `tierName` is their tier when the receipt is read, which the sale itself can have raised;
 * `discountTierName` is the tier whose discount the sale took, or null when it took none.
 */
export type LoyaltyReceipt = {
  tierName: string | null;
  discountTierName: string | null;
  pointsUsed: number;
  pointsEarned: number;
  balance: number;
  mobile: string | null;
};
