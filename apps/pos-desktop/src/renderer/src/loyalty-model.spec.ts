import { describe, expect, it } from "@jest/globals";
import type { CounterLoyalty } from "../../shared/ipc-contract";
import {
  memberDiscountLabel,
  memberDiscountMinor,
  memberMobile,
  perksText,
  pointsFromInput,
  pointsOffer,
  pointsText,
  tierTone,
} from "./loyalty-model";

const member = (balance: number): CounterLoyalty => ({
  programEnabled: true,
  consentText: "I agree.",
  hasMobile: true,
  member: {
    status: "active",
    tier: { id: "00000000-0000-4000-8000-0000000000t1", name: "Silver", rank: 1 },
    pointsBalance: balance,
    pointsValue: `${balance}.00`,
    expiringSoon: null,
    perks: null,
  },
  program: { pointValue: "1.00", minRedeemPoints: 100, maxRedeemPercent: 50, smsReady: true },
});

describe("points as payment (C1 #397)", () => {
  it("offers up to the balance and the programme's share of the bill, in whole points", () => {
    // Bill Rs 1,000.00: half is Rs 500, so 500 points at Rs 1 each.
    expect(pointsOffer(member(1240), 100_000, true)).toEqual({ on: true, min: 100, max: 500, pointValueMinor: 100 });
    expect(pointsOffer(member(240), 100_000, true)).toMatchObject({ on: true, max: 240 });
  });

  it("says why points are off", () => {
    const reason = (loyalty: CounterLoyalty | null, total = 100_000, online = true) => {
      const offer = pointsOffer(loyalty, total, online);
      return offer.on ? null : offer.reason;
    };
    expect(reason(member(1240), 100_000, false)).toMatch(/online/);
    expect(reason(null)).toMatch(/Add a member/);
    expect(reason({ ...member(1240), member: { ...member(1240).member!, status: "left" } })).toMatch(/Add a member/);
    expect(reason({ ...member(1240), programEnabled: false })).toMatch(/turned off/);
    expect(reason({ ...member(1240), program: null })).toMatch(/can't take points/);
    expect(reason({ ...member(1240), program: { ...member(1240).program!, smsReady: false } })).toMatch(/text messages/);
    expect(reason({ ...member(1240), hasMobile: false })).toMatch(/mobile number/);
    expect(reason(member(80))).toBe("Points are spent 100 pts at a time, and they have 80 pts.");
    // Rs 150 bill: half is Rs 75, under the 100-point minimum.
    expect(reason(member(1240), 15_000)).toMatch(/too small/);
  });

  it("reads whole points only, and says points and perks plainly", () => {
    expect(pointsFromInput("1,200")).toBe(1200);
    expect(pointsFromInput("12.5")).toBeNull();
    expect(pointsFromInput("")).toBeNull();
    expect(pointsText(1)).toBe("1 pt");
    expect(pointsText(1240)).toBe("1,240 pts");
    expect(tierTone(0)).toBe(1);
    expect(tierTone(7)).toBe(4);
    expect(perksText({ memberDiscountPercent: "0.00", freeDelivery: false, priority: false })).toBeNull();
    expect(perksText({ memberDiscountPercent: "5.00", freeDelivery: true, priority: true })).toBe(
      "5% member discount · free delivery · refill priority",
    );
  });
});

describe("memberMobile (C1 #397 offline)", () => {
  it("takes out spaces and dashes, and says when it isn't a number yet", () => {
    expect(memberMobile("")).toEqual({ value: null, ok: true });
    expect(memberMobile("  ")).toEqual({ value: null, ok: true });
    expect(memberMobile("077 123-4521")).toEqual({ value: "0771234521", ok: true });
    expect(memberMobile("+94 (77) 123 4521")).toEqual({ value: "+94771234521", ok: true });
    expect(memberMobile("077 12").ok).toBe(false);
    expect(memberMobile("077abc4521").ok).toBe(false);
  });
});

describe("memberDiscountMinor (C1 #397 phase 5c)", () => {
  const gold = (percent: string): CounterLoyalty => {
    const loyalty = member(0);
    return {
      ...loyalty,
      member: {
        ...loyalty.member!,
        tier: { ...loyalty.member!.tier!, name: "Gold" },
        perks: { memberDiscountPercent: percent, freeDelivery: false, priority: false },
      },
    };
  };
  const retail = { loyaltyClass: "retail" as const };

  it("takes the tier's percent off a retail line, rounded to the cent", () => {
    expect(memberDiscountMinor(gold("5.00"), retail, 210_000, 0, true)).toBe(10_500);
    expect(memberDiscountMinor(gold("2.5"), retail, 333, 0, true)).toBe(8);
  });

  it("never takes more than the cashier's own discount leaves", () => {
    expect(memberDiscountMinor(gold("50"), retail, 10_000, 6_000, true)).toBe(4_000);
  });

  it("gives nothing off retail, offline, at 0%, to a member who left or with the programme off", () => {
    expect(memberDiscountMinor(gold("5"), { loyaltyClass: "otc" }, 10_000, 0, true)).toBe(0);
    expect(memberDiscountMinor(gold("5"), {}, 10_000, 0, true)).toBe(0);
    expect(memberDiscountMinor(gold("5"), retail, 10_000, 0, false)).toBe(0);
    expect(memberDiscountMinor(gold("0.00"), retail, 10_000, 0, true)).toBe(0);
    const left = gold("5");
    expect(memberDiscountMinor({ ...left, member: { ...left.member!, status: "left" } }, retail, 10_000, 0, true)).toBe(0);
    expect(memberDiscountMinor({ ...gold("5"), programEnabled: false }, retail, 10_000, 0, true)).toBe(0);
    expect(memberDiscountMinor(null, retail, 10_000, 0, true)).toBe(0);
  });

  it("names the member's tier", () => {
    expect(memberDiscountLabel(gold("5"))).toBe("Member discount (Gold)");
    expect(memberDiscountLabel(null)).toBe("Member discount");
  });
});
