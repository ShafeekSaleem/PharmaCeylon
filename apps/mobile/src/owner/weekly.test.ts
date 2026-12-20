import {
  changeLine,
  dayLabel,
  hasNextWeek,
  hasPreviousWeek,
  marginLine,
  salesCountLine,
  shiftWeek,
  slowMoverLine,
  slowMoverNote,
  topSellerLine,
  weekLabel,
} from "./weekly";

describe("weekly report presentation", () => {
  it("names the week", () => {
    expect(dayLabel("2026-12-07")).toBe("7 Dec");
    expect(weekLabel("2026-12-07", "2026-12-13")).toBe("Mon 7 Dec to Sun 13 Dec");
    expect(weekLabel("2026-12-28", "2027-01-03")).toBe("Mon 28 Dec to Sun 3 Jan");
  });

  it("moves a week at a time, across the year", () => {
    expect(shiftWeek("2026-12-07", 1)).toBe("2026-12-14");
    expect(shiftWeek("2027-01-04", -1)).toBe("2026-12-28");
  });

  it("offers next week until the running week, and previous back to the oldest", () => {
    expect(hasNextWeek({ complete: true })).toBe(true);
    expect(hasNextWeek({ complete: false })).toBe(false);
    expect(hasPreviousWeek({ weekStart: "2026-12-07", earliestWeek: "2026-09-21" })).toBe(true);
    expect(hasPreviousWeek({ weekStart: "2026-09-21", earliestWeek: "2026-09-21" })).toBe(false);
  });

  it("compares with the week before", () => {
    expect(changeLine(112000, 100000)).toBe("Up 12% on the week before");
    expect(changeLine(97000, 100000)).toBe("Down 3% on the week before");
    expect(changeLine(100200, 100000)).toBe("Same as the week before");
    expect(changeLine(5000, 0)).toBeNull();
  });

  it("reads counts and margin", () => {
    expect(salesCountLine(41)).toBe("41 sales");
    expect(salesCountLine(1)).toBe("1 sale");
    expect(marginLine({ revenue: 1000, cost: 600, margin: 400, percent: 40 })).toBe(
      "Margin LKR 400.00 (40%)",
    );
    expect(marginLine({ revenue: 0, cost: 0, margin: 0, percent: null })).toBe("Margin LKR 0.00");
  });

  it("reads top sellers and slow movers", () => {
    expect(topSellerLine({ productId: "p1", name: "Panadol", units: 40, revenue: 2400 })).toBe(
      "40 units · LKR 2,400.00",
    );
    expect(
      slowMoverLine({ productId: "p3", name: "Cetirizine", onHand: 120, value: 4000, lastSoldKey: "2026-11-02" }),
    ).toBe("120 on hand · LKR 4,000.00 · last sold 2 Nov");
    expect(slowMoverLine({ productId: "p4", name: "Zinc", onHand: 6, value: 900, lastSoldKey: null })).toBe(
      "6 on hand · LKR 900.00 · never sold here",
    );
    expect(slowMoverNote("2026-12-13")).toBe("No sale in the 4 weeks to 13 Dec");
  });
});
