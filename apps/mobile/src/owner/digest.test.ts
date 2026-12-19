import {
  branchShown,
  cashLine,
  changeOnLastWeek,
  closeTimeLabel,
  differenceLine,
  digestHeading,
  lastWeekText,
  needsYouLine,
  salesLine,
} from "./digest";

const cash = {
  closedShifts: 3,
  openShifts: 0,
  short: 250,
  over: 50,
  differences: [],
};

describe("digest presentation", () => {
  it("names the day it covers", () => {
    expect(digestHeading({ kind: "morning", dateKey: "2026-12-18" })).toBe(
      "Yesterday, Friday 18 December",
    );
    expect(digestHeading({ kind: "close", dateKey: "2026-12-19" })).toBe(
      "Today so far, Saturday 19 December",
    );
  });

  it("compares with the same weekday last week", () => {
    const sales = { total: 1120, count: 10 };
    expect(changeOnLastWeek(sales, { total: 1000, count: 9 })).toBe(12);
    expect(lastWeekText(sales, { total: 1000, count: 9 }, "2026-12-11", false)).toBe(
      "Up 12% on last Friday",
    );
    expect(lastWeekText({ total: 900, count: 9 }, { total: 1000, count: 9 }, "2026-12-12", true)).toBe(
      "Down 10% on last Saturday by this time",
    );
    expect(lastWeekText(sales, sales, "2026-12-11", false)).toBe("Same as last Friday");
    expect(lastWeekText(sales, { total: 0, count: 0 }, "2026-12-11", false)).toBe(
      "No sales last Friday",
    );
    expect(lastWeekText(null, null, "2026-12-11", false)).toBeNull();
  });

  it("reads sales and cash in one line each", () => {
    expect(salesLine({ total: 48200, count: 63 })).toBe("LKR 48,200.00 from 63 sales");
    expect(salesLine({ total: 100, count: 1 })).toBe("LKR 100.00 from 1 sale");
    expect(cashLine(cash)).toBe("3 shifts closed · LKR 250.00 short · LKR 50.00 over");
    expect(cashLine({ ...cash, short: 0, over: 0, openShifts: 1 })).toBe(
      "3 shifts closed · 1 still open · cash matched",
    );
    expect(cashLine({ ...cash, closedShifts: 0, short: 0, over: 0 })).toBe("No shifts closed");
  });

  it("names the counter and person for a difference", () => {
    expect(
      differenceLine({
        shiftId: "s1",
        shiftNumber: "S-1",
        counterName: "Counter 1",
        staffName: "Nimal",
        difference: -250,
        note: null,
        closedAt: "2026-12-19T14:00:00Z",
      }),
    ).toBe("Counter 1 · Nimal · LKR 250.00 short");
    expect(
      differenceLine({
        shiftId: "s1",
        shiftNumber: "S-1",
        counterName: null,
        staffName: null,
        difference: 50,
        note: null,
        closedAt: "2026-12-19T14:00:00Z",
      }),
    ).toBe("Shift S-1 · LKR 50.00 over");
  });

  it("says what is waiting", () => {
    expect(needsYouLine({ decisions: 0, alerts: 0 })).toBe("Nothing is waiting on you");
    expect(needsYouLine({ decisions: 2, alerts: 1 })).toBe("2 decisions waiting · 1 unread alert");
  });

  it("hides a branch the person can see nothing of", () => {
    expect(
      branchShown({ branchId: "b", name: "B", sales: null, lastWeek: null, cash: null }),
    ).toBe(false);
  });

  it("labels the close times", () => {
    expect(closeTimeLabel("20:00")).toBe("8 PM");
    expect(closeTimeLabel("23:00")).toBe("11 PM");
  });
});
