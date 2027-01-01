import { adjustmentFor } from "./adjust-points-dialog";
import { formatPoints, perkList, perksGained, perksLine, progressPercent, signedPoints, tierTone } from "./loyalty-display";
import { untilFromDate } from "./tier-override-dialog";

describe("loyalty words and numbers (C1 #397)", () => {
  it("colours tiers by rank, with every tier past the fourth as platinum", () => {
    expect([0, 1, 2, 3, 4, 9, -1].map(tierTone)).toEqual([1, 2, 3, 4, 4, 4, 1]);
  });

  it("writes points with a real minus sign", () => {
    expect(formatPoints(1250)).toBe("1,250 pts");
    expect(signedPoints(87)).toBe("+87");
    expect(signedPoints(-1500)).toBe("−1,500");
  });

  it("measures progress to the next tier by spend", () => {
    expect(progressPercent("50000.00", "25000.00")).toBe(66);
    expect(progressPercent("0.00", "25000.00")).toBe(0);
    expect(progressPercent("75000.00", "0.00")).toBe(100);
    expect(progressPercent("oops", "1")).toBe(0);
  });

  it("lists only the perks a tier has", () => {
    expect(perksLine({ earnMultiplier: "1.00", memberDiscountPercent: "0.00", freeDelivery: false, priority: false })).toEqual([]);
    expect(perksLine({ earnMultiplier: "1.50", memberDiscountPercent: "5.00", freeDelivery: true, priority: true })).toEqual([
      "Free delivery",
      "5% off retail items",
      "Priority at the counter",
      "Earns 1.5x points",
    ]);
  });
});

describe("adjusting points by hand", () => {
  it("needs a whole number, a reason, and no more than the balance to remove", () => {
    expect(adjustmentFor("add", "200", "Goodwill for a late delivery", 0)).toEqual({ points: 200 });
    expect(adjustmentFor("remove", "200", "Entered twice", 500)).toEqual({ points: -200 });
    expect(adjustmentFor("remove", "600", "Entered twice", 500)).toHaveProperty("problem");
    expect(adjustmentFor("add", "1.5", "Goodwill", 0)).toHaveProperty("problem");
    expect(adjustmentFor("add", "0", "Goodwill", 0)).toHaveProperty("problem");
    expect(adjustmentFor("add", "2000000", "Goodwill", 0)).toHaveProperty("problem");
    expect(adjustmentFor("add", "200", "ok", 0)).toHaveProperty("problem");
  });
});

describe("the owner's tier end date", () => {
  it("runs to the end of the chosen day, local time", () => {
    const iso = untilFromDate("2027-03-31");
    expect(iso).not.toBeNull();
    const d = new Date(iso as string);
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()]).toEqual([2027, 2, 31, 23, 59]);
    expect(untilFromDate("")).toBeNull();
    expect(untilFromDate("not a date")).toBeNull();
  });
});

it("says what each perk is worth to them, and when it isn't included", () => {
  const values = (perks: Parameters<typeof perkList>[0]) => perkList(perks).map((perk) => [perk.value, perk.included]);
  expect(values({ earnMultiplier: "2.00", memberDiscountPercent: "7.50", freeDelivery: true, priority: true })).toEqual([
    ["7.5% off retail items", true],
    ["Free", true],
    ["Earns 2x", true],
    ["Priority", true],
  ]);
  expect(values({ earnMultiplier: "1.00", memberDiscountPercent: "0.00", freeDelivery: false, priority: false })).toEqual([
    ["None", false],
    ["Usual charge", false],
    ["Usual rate", false],
    ["Usual queue", false],
  ]);
});

it("counts a perk as gained only when it beats what they have", () => {
  const silver = { earnMultiplier: "1.25", memberDiscountPercent: "5.00", freeDelivery: false, priority: true };
  const platinum = { earnMultiplier: "2.00", memberDiscountPercent: "10.00", freeDelivery: true, priority: true };
  expect(perksGained(silver, platinum)).toEqual(["Free delivery", "10% off retail items", "Earns 2x points"]);
  // Set to Platinum by hand, with only the spend for a lower tier.
  expect(perksGained(platinum, silver)).toEqual([]);
});
