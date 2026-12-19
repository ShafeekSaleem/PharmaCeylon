import { monthName, paceLine, parseTarget, percentOf, progressLine } from "./targets";

const branch = {
  branchId: "b1",
  name: "Kandy",
  thisMonth: { yearMonth: "2026-12", target: 1000000, sales: 610000, daysLeft: 13, perDayNeeded: 30000 },
  lastMonth: { yearMonth: "2026-11", target: 900000, sales: 950000 },
  nextMonth: { yearMonth: "2027-01", target: null },
  maySet: true,
};

describe("targets presentation", () => {
  it("names months, with the year only when it changes", () => {
    expect(monthName("2026-12")).toBe("December");
    expect(monthName("2027-01", "2026-12")).toBe("January 2027");
  });

  it("reads progress against a target", () => {
    expect(percentOf(950000, 900000)).toBe(106);
    expect(percentOf(1, null)).toBeNull();
    expect(progressLine(610000, 1000000)).toBe("LKR 610,000.00 of LKR 1,000,000.00 · 61%");
    expect(progressLine(610000, null)).toBe("LKR 610,000.00 · no target set");
  });

  it("says what each remaining day needs", () => {
    expect(paceLine(branch)).toBe("LKR 30,000.00 a day for the last 13 days to reach it");
    expect(paceLine({ ...branch, thisMonth: { ...branch.thisMonth, sales: 1000000, perDayNeeded: 0 } })).toBe(
      "Target reached",
    );
    expect(paceLine({ ...branch, thisMonth: { ...branch.thisMonth, target: null, perDayNeeded: null } })).toBeNull();
  });

  it("reads a typed target", () => {
    expect(parseTarget("1,200,000")).toBe(1200000);
    expect(parseTarget("LKR 950000.50")).toBe(950000.5);
    expect(parseTarget("0")).toBeNull();
    expect(parseTarget("12k")).toBeNull();
  });
});
