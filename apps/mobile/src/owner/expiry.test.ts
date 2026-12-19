import { branchAtRisk, bucketLabel, figureLine } from "./expiry";

describe("expiry presentation", () => {
  it("labels the buckets", () => {
    expect(bucketLabel(30)).toBe("Within 30 days");
    expect(bucketLabel(60)).toBe("31 to 60 days");
  });

  it("reads a figure, with cost only when shown", () => {
    expect(figureLine({ batches: 2, units: 40, retail: 4000, cost: 2500 })).toBe(
      "2 batches · 40 units · LKR 4,000.00 (cost LKR 2,500.00)",
    );
    expect(figureLine({ batches: 1, units: 1, retail: 50, cost: null })).toBe(
      "1 batch · 1 unit · LKR 50.00",
    );
    expect(figureLine({ batches: 0, units: 0, retail: 0, cost: 0 })).toBe("Nothing");
  });

  it("adds up the 90 days", () => {
    expect(
      branchAtRisk({
        branchId: "b",
        name: "B",
        buckets: [
          { withinDays: 30, batches: 1, units: 1, retail: 100, cost: null },
          { withinDays: 60, batches: 1, units: 1, retail: 50, cost: null },
          { withinDays: 90, batches: 0, units: 0, retail: 0, cost: null },
        ],
        expired: { batches: 0, units: 0, retail: 0, cost: null },
      }),
    ).toBe(150);
  });
});
