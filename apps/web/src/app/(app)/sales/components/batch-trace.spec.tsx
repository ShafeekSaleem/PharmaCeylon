import { batchTraceSummary, looksLikeBatch } from "./batch-trace";
import type { BatchTrace } from "../types";

function trace(overrides: Partial<BatchTrace> = {}): BatchTrace {
  return {
    batchNo: "AMX-2311",
    product: {
      id: "p1",
      name: "Amoxil 500 mg capsules",
      genericName: "Amoxicillin",
    },
    expiryDate: "2027-08-31",
    quarantined: false,
    sales: 4,
    branches: 2,
    units: 10,
    namedCustomers: 1,
    walkIn: 2,
    firstSoldAt: "2026-11-02T04:30:00.000Z",
    lastSoldAt: "2026-12-21T08:00:00.000Z",
    ...overrides,
  };
}

it("treats one word of three or more characters as a possible batch", () => {
  expect(looksLikeBatch("AMX-2311")).toBe(true);
  expect(looksLikeBatch("ab")).toBe(false);
  expect(looksLikeBatch("amoxil 500")).toBe(false);
});

it("says where the batch went in one line", () => {
  expect(batchTraceSummary(trace())).toBe(
    "Sold in 4 sales at 2 branches since 2 Nov 2026 · 10 units · 1 named customer, 2 walk-in",
  );
  expect(
    batchTraceSummary(
      trace({ sales: 1, branches: 1, units: 1, namedCustomers: 0, walkIn: 1 }),
    ),
  ).toBe("Sold in 1 sale at 1 branch since 2 Nov 2026 · 1 unit · 1 walk-in");
  expect(batchTraceSummary(trace({ sales: 0 }))).toBe(
    "Not sold yet at the branches you can see.",
  );
});

it("counts units brought back on returns apart", () => {
  expect(batchTraceSummary(trace({ units: 8, returnedUnits: 2 }))).toBe(
    "Sold in 4 sales at 2 branches since 2 Nov 2026 · 8 units out (2 brought back) · 1 named customer, 2 walk-in",
  );
});
