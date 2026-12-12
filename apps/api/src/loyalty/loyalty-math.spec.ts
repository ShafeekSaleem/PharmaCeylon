import {
  DEFAULT_LOYALTY_TIERS,
  allocateFromLots,
  classifyLoyaltyItem,
  expiryFor,
  memberDiscountCents,
  itemClassEarns,
  mobileKey,
  nextTierProgress,
  pointsForSpend,
  qualifyingTier,
  pointsToTakeBack,
  redemptionLimits,
  refundedEligibleCents,
  paidCreditCents,
  saleEarning,
  tierBelow,
} from "./loyalty-math";

const rate = { pointsPerSpendUnit: 1, spendUnit: 100 };
const tiers = DEFAULT_LOYALTY_TIERS.map((tier) => ({ ...tier, id: tier.name }));

describe("mobileKey (C1 #397)", () => {
  it("gives the same key however the number was typed", () => {
    for (const typed of ["0771234521", "077 123 4521", "+94 77 123 4521", "94771234521", "771234521", "0094771234521"])
      expect(mobileKey(typed)).toBe("771234521");
    expect(mobileKey("0112345678")).toBe("112345678");
  });
});

describe("classifyLoyaltyItem", () => {
  it("puts controlled before prescription-only before OTC before retail", () => {
    expect(classifyLoyaltyItem({ isControlled: true, requiresPrescription: true })).toBe("controlled");
    expect(classifyLoyaltyItem({ isControlled: false, requiresPrescription: true, registrationNo: "R1" })).toBe(
      "prescription_only",
    );
    expect(classifyLoyaltyItem({ isControlled: false, requiresPrescription: false, registrationNo: "R1" })).toBe("otc");
    expect(classifyLoyaltyItem({ isControlled: false, requiresPrescription: false, schedule: "III" })).toBe("otc");
    expect(classifyLoyaltyItem({ isControlled: false, requiresPrescription: false, registrationNo: "  " })).toBe("retail");
    expect(classifyLoyaltyItem({ isControlled: false, requiresPrescription: false })).toBe("retail");
  });

  it("earns on retail and OTC only with the starting switches", () => {
    const program = { earnRetail: true, earnOtc: true, earnPrescriptionOnly: false, earnControlled: false };
    expect(itemClassEarns("retail", program)).toBe(true);
    expect(itemClassEarns("otc", program)).toBe(true);
    expect(itemClassEarns("prescription_only", program)).toBe(false);
    expect(itemClassEarns("controlled", program)).toBe(false);
  });
});

describe("pointsForSpend", () => {
  it("gives 1 point per whole LKR 100, rounded down", () => {
    expect(pointsForSpend(99.99, rate)).toBe(0);
    expect(pointsForSpend(100, rate)).toBe(1);
    expect(pointsForSpend("4999.00", rate)).toBe(49);
  });

  it("applies the tier multiplier to the base points, rounding down once", () => {
    expect(pointsForSpend(4999, rate, 1.5)).toBe(73);
    expect(pointsForSpend(4999, rate, "1.25")).toBe(61);
    expect(pointsForSpend(4999, rate, 2)).toBe(98);
  });

  it("gives nothing for no spend, a refund-sized negative or a switched-off rate", () => {
    expect(pointsForSpend(0, rate)).toBe(0);
    expect(pointsForSpend(-500, rate)).toBe(0);
    expect(pointsForSpend(500, { pointsPerSpendUnit: 0, spendUnit: 100 })).toBe(0);
  });

  it("follows a changed rate", () => {
    expect(pointsForSpend(1000, { pointsPerSpendUnit: 3, spendUnit: 250 })).toBe(12);
  });
});

describe("expiryFor", () => {
  it("is the same moment the given months later", () => {
    expect(expiryFor(new Date("2026-12-11T10:00:00Z"), 12).toISOString()).toBe("2027-12-11T10:00:00.000Z");
  });

  it("clamps to the end of a shorter month", () => {
    expect(expiryFor(new Date("2026-01-31T00:00:00Z"), 1).toISOString()).toBe("2026-02-28T00:00:00.000Z");
    expect(expiryFor(new Date("2028-02-29T00:00:00Z"), 12).toISOString()).toBe("2029-02-28T00:00:00.000Z");
  });
});

describe("qualifyingTier", () => {
  it("starts every member in the entry tier", () => {
    expect(qualifyingTier(tiers, 0, 0)?.name).toBe("Member");
  });

  it("needs both spend and visits", () => {
    expect(qualifyingTier(tiers, 25_000, 1)?.name).toBe("Silver");
    // Gold spend with three visits stays Silver: one big purchase does not lift someone to Gold.
    expect(qualifyingTier(tiers, 80_000, 3)?.name).toBe("Silver");
    expect(qualifyingTier(tiers, 80_000, 4)?.name).toBe("Gold");
    expect(qualifyingTier(tiers, 250_000, 5)?.name).toBe("Gold");
    expect(qualifyingTier(tiers, 250_000, 6)?.name).toBe("Platinum");
  });

  it("returns null with no tiers", () => {
    expect(qualifyingTier([], 100, 1)).toBeNull();
  });

  it("shows what is left to the next tier", () => {
    const silver = tiers[1]!;
    expect(nextTierProgress(tiers, silver, 60_000, 2)).toEqual({ tier: tiers[2], spendLeft: 15_000, visitsLeft: 2 });
    expect(nextTierProgress(tiers, tiers[3]!, 300_000, 9)).toBeNull();
  });
});

describe("redemptionLimits", () => {
  const rules = { pointValue: 1, minRedeemPoints: 100, maxRedeemPercent: 50 };

  it("is the smallest of the balance, half the bill and the eligible lines", () => {
    expect(redemptionLimits({ balance: 4860, billTotal: 7344, eligibleTotal: 6966, rules })).toEqual({ min: 100, max: 3672 });
    expect(redemptionLimits({ balance: 4860, billTotal: 7344, eligibleTotal: 1200, rules }).max).toBe(1200);
    expect(redemptionLimits({ balance: 500, billTotal: 7344, eligibleTotal: 6966, rules }).max).toBe(500);
  });

  it("offers nothing below the minimum", () => {
    expect(redemptionLimits({ balance: 99, billTotal: 7344, eligibleTotal: 6966, rules }).max).toBe(0);
    expect(redemptionLimits({ balance: 4860, billTotal: 150, eligibleTotal: 150, rules }).max).toBe(0);
  });

  it("follows the point value", () => {
    expect(
      redemptionLimits({ balance: 10_000, billTotal: 1000, eligibleTotal: 1000, rules: { ...rules, pointValue: 0.5 } }).max,
    ).toBe(1000);
  });
});

describe("allocateFromLots", () => {
  it("takes from lots in the order given and reports a shortfall", () => {
    const lots = [
      { id: "a", remainingPoints: 30 },
      { id: "b", remainingPoints: 0 },
      { id: "c", remainingPoints: 50 },
    ];
    expect(allocateFromLots(lots, 60)).toEqual({
      allocations: [
        { lotId: "a", points: 30 },
        { lotId: "c", points: 30 },
      ],
      shortfall: 0,
    });
    expect(allocateFromLots(lots, 100)).toEqual({
      allocations: [
        { lotId: "a", points: 30 },
        { lotId: "c", points: 50 },
      ],
      shortfall: 20,
    });
  });

  it("refuses a fraction or a negative", () => {
    expect(() => allocateFromLots([], 1.5)).toThrow(RangeError);
    expect(() => allocateFromLots([], -1)).toThrow(RangeError);
  });
});

describe("saleEarning", () => {
  const program = {
    earnRetail: true,
    earnOtc: true,
    earnPrescriptionOnly: false,
    earnControlled: false,
    pointsPerSpendUnit: 1,
    spendUnit: 100,
    creditEarnsWhenPaid: true,
  };
  const line = (over: Partial<Parameters<typeof saleEarning>[0]["lines"][number]>) => ({
    productId: "p1",
    batchId: "b1",
    qty: 1,
    itemClass: "retail" as const,
    lineTotal: "0",
    taxAmount: "0",
    ...over,
  });

  it("counts line totals net of tax on the lines that earn, merged per batch", () => {
    const result = saleEarning({
      lines: [
        line({ qty: 2, lineTotal: "2360.00", taxAmount: "360.00" }),
        line({ qty: 1, lineTotal: "1000.00" }),
        line({ productId: "rx", itemClass: "prescription_only", lineTotal: "5000.00" }),
      ],
      program,
      grandTotal: "8360.00",
      creditTotal: "0",
      multiplier: 1,
    });
    expect(result).toEqual({
      eligibleCents: 300_000,
      earningCents: 300_000,
      points: 30,
      lines: [{ productId: "p1", batchId: "b1", qty: 3, eligibleCents: 300_000 }],
    });
  });

  it("earns only on the share paid now when credit waits for payment", () => {
    const base = { lines: [line({ lineTotal: "3000.00" })], program, grandTotal: "3000.00", creditTotal: "2000.00", multiplier: 1 };
    expect(saleEarning(base).points).toBe(10);
    expect(saleEarning({ ...base, program: { ...program, creditEarnsWhenPaid: false } }).points).toBe(30);
  });

  it("earns nothing on the share paid with points, whatever the credit setting", () => {
    const base = { lines: [line({ lineTotal: "3000.00" })], program, grandTotal: "3000.00", creditTotal: "0", pointsTotal: "1000.00", multiplier: 1 };
    expect(saleEarning(base).points).toBe(20);
    expect(saleEarning({ ...base, program: { ...program, creditEarnsWhenPaid: false } }).points).toBe(20);
    expect(saleEarning({ ...base, creditTotal: "2000.00" }).points).toBe(0);
  });
});

describe("paidCreditCents", () => {
  it("gives the value earned at the sale and the value once the credit share is paid", () => {
    expect(paidCreditCents({ eligibleCents: 300_000, grandTotal: "3000.00", creditTotal: "2000.00", pointsTotal: "0" })).toEqual({
      fullCents: 300_000,
      baseCents: 100_000,
    });
  });

  it("matches what saleEarning held back, and never lets the points share earn", () => {
    const sale = saleEarning({
      lines: [{ productId: "p", batchId: "b", qty: 1, itemClass: "retail", lineTotal: "3000.00", taxAmount: "0" }],
      program: { earnRetail: true, earnOtc: true, earnPrescriptionOnly: false, earnControlled: false, pointsPerSpendUnit: 1, spendUnit: 100, creditEarnsWhenPaid: true },
      grandTotal: "3000.00",
      creditTotal: "1000.00",
      pointsTotal: "500.00",
      multiplier: 1,
    });
    const paid = paidCreditCents({ eligibleCents: sale.eligibleCents, grandTotal: "3000.00", creditTotal: "1000.00", pointsTotal: "500.00" });
    expect(paid.baseCents).toBe(sale.earningCents);
    expect(paid.fullCents).toBe(250_000);
  });
});

describe("refund take-back", () => {
  const basis = [{ productId: "p1", batchId: "b1", qty: 3, eligibleCents: 300_000 }];

  it("values returned units at their eligible price as sold, and ignores lines that never earned", () => {
    expect(refundedEligibleCents(basis, [{ productId: "p1", batchId: "b1", qty: 1 }])).toBe(100_000);
    expect(refundedEligibleCents(basis, [{ productId: "rx", batchId: "b9", qty: 4 }])).toBe(0);
  });

  it("adds part refunds up to the whole of the points earned", () => {
    const first = pointsToTakeBack({ earnedPoints: 31, reversedPoints: 0, eligibleCents: 300_000, refundedCentsAfter: 100_000, wholeSaleReturned: false });
    expect(first).toBe(10);
    const second = pointsToTakeBack({ earnedPoints: 31, reversedPoints: first, eligibleCents: 300_000, refundedCentsAfter: 200_000, wholeSaleReturned: false });
    expect(second).toBe(10);
    const last = pointsToTakeBack({ earnedPoints: 31, reversedPoints: first + second, eligibleCents: 300_000, refundedCentsAfter: 300_000, wholeSaleReturned: true });
    expect(first + second + last).toBe(31);
  });

  it("takes nothing more once everything is back", () => {
    expect(pointsToTakeBack({ earnedPoints: 20, reversedPoints: 20, eligibleCents: 1, refundedCentsAfter: 1, wholeSaleReturned: true })).toBe(0);
  });
});

describe("tierBelow", () => {
  it("is the next lower rank, or nothing at the bottom", () => {
    const tiers = [{ rank: 0 }, { rank: 2 }, { rank: 1 }];
    expect(tierBelow(tiers, { rank: 2 })).toEqual({ rank: 1 });
    expect(tierBelow(tiers, { rank: 0 })).toBeNull();
  });
});

describe("memberDiscountCents (C1 #397 phase 5c)", () => {
  it("takes the tier's percent off the line, rounded to the cent", () => {
    expect(memberDiscountCents(210_000, "5.00")).toBe(10_500);
    expect(memberDiscountCents(333, "2.5")).toBe(8);
  });
  it("gives nothing for 0%, a free line or a negative percent", () => {
    expect(memberDiscountCents(210_000, "0")).toBe(0);
    expect(memberDiscountCents(0, "5")).toBe(0);
  });
  it("never takes more than what the cashier's own discount left of the line", () => {
    expect(memberDiscountCents(10_000, "50", 6_000)).toBe(4_000);
    expect(memberDiscountCents(10_000, "5", 10_000)).toBe(0);
  });
});
