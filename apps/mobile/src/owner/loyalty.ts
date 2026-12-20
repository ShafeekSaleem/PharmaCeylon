import {
  formatDayMonth,
  formatDisplayDate,
  type CustomerLoyaltyResponse,
  type LoyaltyLedgerItem,
  type LoyaltyLedgerKindName,
  type LoyaltyMemberSummary,
} from "@pharmaceylon/shared";
import type { CustomerSearch } from "../api/loyalty";
import { localDateWords } from "../i18n/dates";
import { type Phrase, t } from "../i18n/words";
import { formatMoney } from "../ui/format";
import { ownerLookupWords } from "./ownerLookup.words";

/**
 * Phone plan Phase 4 item 5: how "Loyalty lookup" reads and what a search sends. Read only:
 * signing up, adjusting and spending points stay at the counter (D6).
 */

const PHONE_LIKE = /^[+\d][\d\s()-]*$/;

/**
 * What was typed, as a search: digits and phone punctuation only is a phone number, sent once it
 * has seven digits; anything else is a name, sent from two characters. The API matches the
 * phone as it was saved, character for character, so the phone search sends what was typed.
 * Null when too short to send.
 */
export function customerSearchOf(typed: string): CustomerSearch | null {
  const text = typed.trim().replace(/\s+/g, " ");
  if (PHONE_LIKE.test(text)) {
    return text.replace(/\D/g, "").length >= 7 ? { by: "phone", text } : null;
  }
  if (text.replace(/\s+/g, "").length >= 2) return { by: "name", text };
  return null;
}

export function customerSearchHint(
  search: CustomerSearch | null,
  typed: string,
): string | null {
  const text = typed.trim();
  if (!text) return t(ownerLookupWords.loyaltyHintEmpty);
  if (search) return null;
  return PHONE_LIKE.test(text)
    ? t(ownerLookupWords.loyaltyHintPhone)
    : t(ownerLookupWords.loyaltyHintName);
}

/**
 * A customer's phone in a results row, hidden but for the last three digits ("07•••••123"). A
 * number of nine digits or more keeps its first two, the network prefix. Rows for a name search
 * list other people, so their full numbers aren't spelt out.
 */
export function maskPhone(phone: string | null | undefined): string | null {
  const digits = (phone ?? "").replace(/\D/g, "");
  if (!digits) return null;
  if (digits.length <= 3) return "•".repeat(digits.length);
  const keepStart = digits.length >= 9 ? 2 : 0;
  const hidden = digits.length - 3 - keepStart;
  return `${digits.slice(0, keepStart)}${"•".repeat(hidden)}${digits.slice(-3)}`;
}

/** "1,240", whole points with comma thousands. */
export function pointsCount(points: number): string {
  return String(Math.abs(Math.trunc(points))).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** "1 point", "1,240 points". */
export function pointsText(points: number): string {
  // `count` is the written number ("1,240"), which `t` reads as one only for exactly "1".
  const phrase = points < 0 ? ownerLookupWords.loyaltyPointsMinus : ownerLookupWords.loyaltyPoints;
  return t(phrase, { count: pointsCount(points) });
}

/** "+87" or "−1,500" for a points row; the minus is a real minus sign. */
export function signedPoints(points: number): string {
  return `${points < 0 ? "−" : "+"}${pointsCount(points)}`;
}

/**
 * "Gold · 1,240 points (worth LKR 124.00)"; a member with no tier reads "Member", and someone
 * who left "Former member".
 */
export function tierPointsLine(member: LoyaltyMemberSummary): string {
  const tier =
    member.status === "left"
      ? t(ownerLookupWords.loyaltyFormerMember)
      : (member.tier?.name ?? t(ownerLookupWords.loyaltyMember));
  const amount = formatMoney(Number(member.pointsValue));
  return t(ownerLookupWords.loyaltyTierPoints, {
    tier,
    points: pointsText(member.pointsBalance),
    amount,
  });
}

/** "300 points expire from 3 Jan": points due to expire in the next 30 days, and the first date. */
export function expiringLine(member: LoyaltyMemberSummary): string | null {
  const soon = member.expiringSoon;
  if (!soon || soon.points <= 0) return null;
  return t(ownerLookupWords.loyaltyExpiring, {
    count: pointsCount(soon.points),
    date: localDateWords(formatDayMonth(soon.firstOn)),
  });
}

/**
 * How far the member is from the next tier, as the web's customer page says it: "To Gold:
 * LKR 5,000.00 more spend and 2 more visits", or "On the top tier". Null for someone who left,
 * or when the pharmacy has no tiers.
 */
export function progressLine(member: LoyaltyMemberSummary): string | null {
  if (member.status !== "active") return null;
  const next = member.nextTier;
  if (!next) return member.tier ? t(ownerLookupWords.loyaltyTopTier) : null;
  const amount = formatMoney(Number(next.spendLeft));
  return next.visitsLeft > 0
    ? t(ownerLookupWords.loyaltyToTierVisits, {
        tier: next.tier.name,
        amount,
        count: next.visitsLeft,
      })
    : t(ownerLookupWords.loyaltyToTier, { tier: next.tier.name, amount });
}

/** Spend towards the next tier, 0 to 100 (the web's `progressPercent`); null with no next tier. */
export function progressPercent(member: LoyaltyMemberSummary): number | null {
  if (member.status !== "active" || !member.nextTier) return null;
  const done = Number(member.qualifyingSpend);
  const left = Number(member.nextTier.spendLeft);
  if (!(done >= 0) || !(left >= 0)) return 0;
  if (left === 0) return 100;
  return Math.max(0, Math.min(100, Math.floor((done / (done + left)) * 100)));
}

/** "Member since 18 Nov 2026 · joined at Kandy". */
export function memberSinceLine(member: LoyaltyMemberSummary): string {
  const branch = member.consent?.branch?.name;
  const since = t(ownerLookupWords.loyaltyMemberSince, {
    date: localDateWords(formatDisplayDate(member.enrolledAt)),
  });
  return branch ? `${since} · ${t(ownerLookupWords.loyaltyJoinedAt, { branch })}` : since;
}

/** "Spent LKR 42,000.00 and 9 visits in the last 12 months". */
export function spendLine(member: LoyaltyMemberSummary): string {
  return t(ownerLookupWords.loyaltySpend, {
    amount: formatMoney(Number(member.qualifyingSpend)),
    count: member.qualifyingVisits,
  });
}

/**
 * The line shown instead of (or above) the card when the customer isn't an active member, or
 * the programme is off. Null for an active member while the programme runs.
 */
export function membershipNote(loyalty: CustomerLoyaltyResponse): string | null {
  const member = loyalty.member;
  if (!member) {
    return t(
      loyalty.programEnabled
        ? ownerLookupWords.loyaltyNotMemberYet
        : ownerLookupWords.loyaltyNotMemberOff,
    );
  }
  if (member.status === "left") {
    return member.leftAt
      ? t(ownerLookupWords.loyaltyLeftOn, {
          date: localDateWords(formatDisplayDate(member.leftAt)),
        })
      : t(ownerLookupWords.loyaltyLeft);
  }
  if (!loyalty.programEnabled) {
    return t(ownerLookupWords.loyaltyProgrammeOff);
  }
  return null;
}

const KIND_WORDS: Record<LoyaltyLedgerKindName, Phrase> = {
  earn: ownerLookupWords.loyaltyKindEarn,
  redeem: ownerLookupWords.loyaltyKindRedeem,
  earn_reversal: ownerLookupWords.loyaltyKindEarnReversal,
  redeem_reversal: ownerLookupWords.loyaltyKindRedeemReversal,
  expire: ownerLookupWords.loyaltyKindExpire,
  adjust: ownerLookupWords.loyaltyKindAdjust,
};

export function ledgerKindWord(kind: LoyaltyLedgerKindName): string {
  const phrase = KIND_WORDS[kind] as Phrase | undefined;
  return phrase ? t(phrase) : kind;
}

/** "18 Dec · Kandy · KDY-0001234", with the reason for a hand adjustment. */
export function ledgerDetails(item: LoyaltyLedgerItem): string {
  return [
    localDateWords(formatDayMonth(item.occurredAt)),
    item.branch?.name ?? null,
    item.sale?.invoiceNo ?? null,
    item.kind === "adjust" && item.reason ? item.reason : null,
  ]
    .filter(Boolean)
    .join(" · ");
}
