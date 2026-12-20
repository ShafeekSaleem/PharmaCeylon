import {
  formatDayMonth,
  formatDisplayDate,
  type CustomerLoyaltyResponse,
  type LoyaltyLedgerItem,
  type LoyaltyLedgerKindName,
  type LoyaltyMemberSummary,
} from "@pharmaceylon/shared";
import type { CustomerSearch } from "../api/loyalty";
import { formatMoney } from "../ui/format";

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
  if (!text) return "Type a customer's phone number or name.";
  if (search) return null;
  return PHONE_LIKE.test(text)
    ? "Type at least 7 digits of the phone number."
    : "Type at least 2 letters of the name.";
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
  const sign = points < 0 ? "−" : "";
  return `${sign}${pointsCount(points)} ${Math.abs(points) === 1 ? "point" : "points"}`;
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
  const tier = member.status === "left" ? "Former member" : (member.tier?.name ?? "Member");
  const worth = formatMoney(Number(member.pointsValue));
  return `${tier} · ${pointsText(member.pointsBalance)} (worth ${worth})`;
}

/** "300 points expire from 3 Jan": points due to expire in the next 30 days, and the first date. */
export function expiringLine(member: LoyaltyMemberSummary): string | null {
  const soon = member.expiringSoon;
  if (!soon || soon.points <= 0) return null;
  const verb = soon.points === 1 ? "expires" : "expire";
  return `${pointsText(soon.points)} ${verb} from ${formatDayMonth(soon.firstOn)}`;
}

/**
 * How far the member is from the next tier, as the web's customer page says it: "To Gold:
 * LKR 5,000.00 more spend and 2 more visits", or "On the top tier". Null for someone who left,
 * or when the pharmacy has no tiers.
 */
export function progressLine(member: LoyaltyMemberSummary): string | null {
  if (member.status !== "active") return null;
  const next = member.nextTier;
  if (!next) return member.tier ? "On the top tier" : null;
  const visits =
    next.visitsLeft > 0
      ? ` and ${next.visitsLeft} more ${next.visitsLeft === 1 ? "visit" : "visits"}`
      : "";
  return `To ${next.tier.name}: ${formatMoney(Number(next.spendLeft))} more spend${visits}`;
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
  const since = `Member since ${formatDisplayDate(member.enrolledAt)}`;
  return branch ? `${since} · joined at ${branch}` : since;
}

/** "Spent LKR 42,000.00 and 9 visits in the last 12 months". */
export function spendLine(member: LoyaltyMemberSummary): string {
  const visits = `${member.qualifyingVisits} ${member.qualifyingVisits === 1 ? "visit" : "visits"}`;
  return `Spent ${formatMoney(Number(member.qualifyingSpend))} and ${visits} in the last 12 months`;
}

/**
 * The line shown instead of (or above) the card when the customer isn't an active member, or
 * the programme is off. Null for an active member while the programme runs.
 */
export function membershipNote(loyalty: CustomerLoyaltyResponse): string | null {
  const member = loyalty.member;
  if (!member) {
    return loyalty.programEnabled
      ? "Not a member yet. Signing up is done at the counter."
      : "Not a member. The rewards programme is off in Settings.";
  }
  if (member.status === "left") {
    return member.leftAt
      ? `Left the rewards programme on ${formatDisplayDate(member.leftAt)}.`
      : "Left the rewards programme.";
  }
  if (!loyalty.programEnabled) {
    return "The rewards programme is off in Settings, so no points are earned or spent now.";
  }
  return null;
}

const KIND_WORDS: Record<LoyaltyLedgerKindName, string> = {
  earn: "Earned",
  redeem: "Spent",
  earn_reversal: "Taken back by a refund",
  redeem_reversal: "Given back",
  expire: "Expired",
  adjust: "Adjusted",
};

export function ledgerKindWord(kind: LoyaltyLedgerKindName): string {
  return KIND_WORDS[kind] ?? kind;
}

/** "18 Dec · Kandy · KDY-0001234", with the reason for a hand adjustment. */
export function ledgerDetails(item: LoyaltyLedgerItem): string {
  return [
    formatDayMonth(item.occurredAt),
    item.branch?.name ?? null,
    item.sale?.invoiceNo ?? null,
    item.kind === "adjust" && item.reason ? item.reason : null,
  ]
    .filter(Boolean)
    .join(" · ");
}
