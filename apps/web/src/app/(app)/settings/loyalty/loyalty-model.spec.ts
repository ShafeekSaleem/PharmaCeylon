import { SETTINGS } from "./loyalty-fixture";
import { draftFrom, earnRateLine, groupDigits, loyaltyChanges, newTier, toLoyaltyInput, ungroupDigits } from "./loyalty-model";


describe("Settings › Rewards form (C1 #397)", () => {
  it("round-trips what is saved without inventing changes", () => {
    const d = draftFrom(SETTINGS);
    expect(d.smsCodeMinutes).toBe("5");
    expect(d.tiers[2]?.qualifyingSpend).toBe("75000");
    expect(loyaltyChanges(d, d)).toEqual([]);
    const result = toLoyaltyInput(d);
    expect("input" in result && result.input.smsCodeTtlSeconds).toBe(300);
    expect("input" in result && result.input.tiers.map((t) => t.qualifyingSpend)).toEqual([0, 25000, 75000]);
  });

  it("names each change for the Save bar", () => {
    const saved = draftFrom(SETTINGS);
    const draft = { ...saved, enabled: true, tiers: saved.tiers.map((t, i) => (i === 2 ? { ...t, memberDiscountPercent: "5" } : t)) };
    expect(loyaltyChanges(saved, draft)).toEqual(["rewards programme on", "Gold discount 0% to 5%"]);
    expect(loyaltyChanges(saved, { ...saved, tiers: [...saved.tiers, newTier(saved.tiers[2])] })).toEqual(["tier 4 added"]);
    expect(loyaltyChanges(saved, { ...saved, tiers: saved.tiers.slice(0, 2) })).toEqual(["Gold removed"]);
    expect(
      loyaltyChanges(saved, {
        ...saved,
        expiryMonths: "",
        earnControlled: true,
        tiers: saved.tiers.map((t, i) => (i === 1 ? { ...t, name: "Plus", qualifyingSpend: "30000" } : t)),
      }),
    ).toEqual([
      "Silver renamed Plus",
      "Plus spend LKR 25,000 to LKR 30,000",
      "controlled medicines on",
      "points expire after 12 months to empty",
    ]);
  });

  it("groups thousands without touching a half-typed value", () => {
    expect(groupDigits("200000")).toBe("200,000");
    expect(groupDigits("1000.5")).toBe("1,000.5");
    expect(groupDigits("12a")).toBe("12a");
    expect(groupDigits("")).toBe("");
  });

  it("takes out commas that group thousands, and leaves a decimal comma to be corrected", () => {
    expect(ungroupDigits("25,000")).toBe("25000");
    expect(ungroupDigits("1,234,567.5")).toBe("1234567.5");
    expect(ungroupDigits("2,5")).toBe("2,5");
    expect(ungroupDigits("25,00")).toBe("25,00");
    const d = draftFrom(SETTINGS);
    expect(toLoyaltyInput({ ...d, pointValue: "2,5" })).toEqual({ problem: "What one point is worth must be a number." });
  });

  it("holds the same rules as the API, in words", () => {
    const d = draftFrom(SETTINGS);
    const problem = (patch: object) => {
      const r = toLoyaltyInput({ ...d, ...patch });
      return "problem" in r ? r.problem : null;
    };
    expect(problem({ maxRedeemPercent: "150" })).toBe("Most of one bill must be from 1 to 100.");
    expect(problem({ smsCodeLength: "3" })).toBe("Code length must be from 4 to 8.");
    expect(problem({ pointValue: "0.005" })).toBe("What one point is worth can have at most two decimal places.");
    const tiers = (i: number, patch: object) => d.tiers.map((t, n) => (n === i ? { ...t, ...patch } : t));
    expect(problem({ tiers: tiers(1, { qualifyingSpend: "75000" }) })).toBe("Gold needs more spend than Silver.");
    expect(problem({ tiers: tiers(0, { qualifyingSpend: "10" }) })).toBe(
      "Member is the tier every member starts in, so it needs no spend or visits.",
    );
    expect(problem({ tiers: tiers(2, { name: "silver" }) })).toBe("Two tiers are called silver.");
    expect(problem({ tiers: tiers(1, { name: " " }) })).toBe("Tier 2 needs a name.");
  });

  it("says what the earning rate comes to", () => {
    expect(earnRateLine(draftFrom(SETTINGS))).toBe("1 point for every LKR 100, which is 1% back in the Member tier.");
  });
});
