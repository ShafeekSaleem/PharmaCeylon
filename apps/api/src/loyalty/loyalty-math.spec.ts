import {
  DEFAULT_LOYALTY_TIERS,
  allocateFromLots,
  classifyLoyaltyItem,
  expiryFor,
  itemClassEarns,
  nextTierProgress,
  pointsForSpend,
  qualifyingTier,
  redemptionLimits,
} from "./loyalty-math";

const rate = { pointsPerSpendUnit: 1, spendUnit: 100 };
const tiers = DEFAULT_LOYALTY_TIERS.map((tier) => ({ ...tier, id: tier.name }));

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
