/**
 * C1 #397: what the counter works out about a member before it offers points as payment.
 * The server checks all of it again at checkout, and also limits points to the items that earn
 * them, which only it knows; its refusal then says how many points the bill can take.
 */
import { DISPLAY_LOCALE, OFFLINE_LOYALTY_MOBILE_PATTERN } from "@pharmaceylon/shared";
import type { CatalogProduct, CounterLoyalty, PointsCode } from "../../shared/ipc-contract";
import { minor, money } from "./sell-model";

const whole = new Intl.NumberFormat(DISPLAY_LOCALE, { maximumFractionDigits: 0 });

/** "1,240 pts", "1 pt". */
export function pointsText(points: number) {
  return `${whole.format(points)} ${points === 1 ? "pt" : "pts"}`;
}

/** Tier badge colour 1–4 by rank, the same four as the web's customer page. */
export function tierTone(rank: number): 1 | 2 | 3 | 4 {
  return Math.min(4, Math.max(1, Math.floor(rank) + 1)) as 1 | 2 | 3 | 4;
}

/** The perks a member has today, in a few words; null when there are none to tell. */
export function perksText(perks: NonNullable<CounterLoyalty["member"]>["perks"]) {
  if (!perks) return null;
  const parts: string[] = [];
  const discount = Number(perks.memberDiscountPercent);
  if (discount > 0) parts.push(`${whole.format(discount)}% member discount`);
  if (perks.freeDelivery) parts.push("free delivery");
  if (perks.priority) parts.push("refill priority");
  if (!parts.length) return null;
  const text = parts.join(" · ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The payment made with points on this sale, once the member's code is checked. */
export type PointsPayment = {
  code: PointsCode;
  points: number;
  amountMinor: number;
};

export type PointsOffer =
  | { on: false; reason: string }
  | { on: true; min: number; max: number; pointValueMinor: number };

/** Whether points can pay part of this bill, and how many: the counter's own limits. */
export function pointsOffer(
  loyalty: CounterLoyalty | null,
  totalMinor: number,
  online: boolean,
): PointsOffer {
  if (!online) return { on: false, reason: "Points can only be spent while the counter is online." };
  const member = loyalty?.member;
  if (!loyalty || !member || member.status !== "active")
    return { on: false, reason: "Add a member to the sale to pay with points." };
  if (!loyalty.programEnabled) return { on: false, reason: "The rewards programme is turned off." };
  const program = loyalty.program;
  if (!program) return { on: false, reason: "This server can't take points at the counter yet." };
  if (!program.smsReady)
    return {
      on: false,
      reason: "Points can't be spent yet: the owner hasn't set up text messages for the codes.",
    };
  if (!loyalty.hasMobile)
    return {
      on: false,
      reason: "The customer needs a mobile number on file to get the code.",
    };
  const pointValueMinor = minor(program.pointValue);
  if (pointValueMinor <= 0) return { on: false, reason: "Points have no value set." };
  const shareMinor = Math.floor((totalMinor * program.maxRedeemPercent) / 100);
  const max = Math.min(member.pointsBalance, Math.floor(shareMinor / pointValueMinor));
  if (member.pointsBalance < program.minRedeemPoints)
    return {
      on: false,
      reason: `Points are spent ${pointsText(program.minRedeemPoints)} at a time, and they have ${pointsText(member.pointsBalance)}.`,
    };
  if (max < program.minRedeemPoints)
    return {
      on: false,
      reason: `This bill is too small: points pay up to ${program.maxRedeemPercent}% of it, at least ${pointsText(program.minRedeemPoints)} at a time.`,
    };
  return { on: true, min: program.minRedeemPoints, max, pointValueMinor };
}

/** Whole points typed at the till, or null when it isn't a whole number. */
export function pointsFromInput(value: string): number | null {
  const trimmed = value.replace(/[,\s]/g, "");
  if (!/^\d{1,7}$/.test(trimmed)) return null;
  return Number(trimmed);
}

/** What the points pay, said on the tender line: "300 pts · Rs 300.00". */
export function pointsPaymentText(payment: PointsPayment) {
  return `${pointsText(payment.points)} · Rs ${money(payment.amountMinor)}`;
}

/**
 * C1 #397 offline: the member's mobile number as the cashier typed it, with spaces, dashes and
 * brackets taken out. `value` is what goes with the sale (null when nothing was typed); `ok` is
 * false while what was typed isn't a phone number yet.
 */
export function memberMobile(typed: string): { value: string | null; ok: boolean } {
  const value = typed.replace(/[\s().-]/g, "");
  if (value === "") return { value: null, ok: true };
  return { value, ok: OFFLINE_LOYALTY_MOBILE_PATTERN.test(value) };
}

/**
 * C1 #397 phase 5c: the member discount on one line, in cents. Only a retail item, only for an
 * active member of a programme that's on, only while online, at the tier's percent of the line
 * rounded to the cent, and never more than the cashier's own discount leaves. The server works
 * it out the same way and refuses a sale where the two differ.
 */
export function memberDiscountMinor(
  loyalty: CounterLoyalty | null,
  product: Pick<CatalogProduct, "loyaltyClass">,
  grossMinor: number,
  otherDiscountMinor: number,
  online: boolean,
): number {
  if (!online || !loyalty?.programEnabled) return 0;
  const member = loyalty.member;
  if (!member || member.status !== "active" || product.loyaltyClass !== "retail") return 0;
  const hundredths = Math.round(Number(member.perks?.memberDiscountPercent ?? 0) * 100);
  if (!Number.isFinite(hundredths) || hundredths <= 0 || grossMinor <= 0) return 0;
  const discount = Math.round((grossMinor * hundredths) / 10_000);
  return Math.max(0, Math.min(discount, grossMinor - Math.max(0, otherDiscountMinor)));
}

/** "Member discount (Gold)", or without the tier when the counter doesn't know it. */
export function memberDiscountLabel(loyalty: CounterLoyalty | null) {
  const tier = loyalty?.member?.tier?.name;
  return tier ? `Member discount (${tier})` : "Member discount";
}
