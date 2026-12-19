import { branchCashLine, shiftCashLine, shiftDifference } from "./cash";

const closed = {
  shiftId: "1",
  shiftNumber: "S-1",
  staffName: "Nimal",
  openedAt: "2026-12-19T03:00:00Z",
  closedAt: "2026-12-19T09:00:00Z",
  openingCash: 5000,
  expectedCash: 10000,
  countedCash: 9750,
  difference: -250,
  note: null,
  assisted: false,
};
const open = { ...closed, closedAt: null, countedCash: null, difference: null, expectedCash: 14000 };

describe("cash presentation", () => {
  it("reads closed and open shifts", () => {
    expect(shiftCashLine(closed)).toBe("Expected LKR 10,000.00 · counted LKR 9,750.00");
    expect(shiftCashLine(open)).toBe("Should hold LKR 14,000.00 so far");
  });

  it("names the difference", () => {
    expect(shiftDifference(closed)).toEqual({ text: "LKR 250.00 short", tone: "short" });
    expect(shiftDifference({ ...closed, difference: 50 })).toEqual({ text: "LKR 50.00 over", tone: "over" });
    expect(shiftDifference({ ...closed, difference: 0 })).toEqual({ text: "Matched", tone: "matched" });
    expect(shiftDifference(open)).toEqual({ text: "Still open", tone: "open" });
  });

  it("sums a branch in one line", () => {
    const branch = {
      branchId: "b1",
      name: "Kandy",
      counters: [{ counterId: "c1", counterName: "Counter 1", shifts: [closed, open] }],
      totals: { expected: 24000, counted: 9750, short: 250, over: 0, openShifts: 1 },
    };
    expect(branchCashLine(branch)).toBe("2 shifts · 1 open · LKR 250.00 short");
    expect(branchCashLine({ ...branch, counters: [] })).toBe("No shifts that day");
  });
});
