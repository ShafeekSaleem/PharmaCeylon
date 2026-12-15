import {
  matchTransfers,
  paymentSummary,
  profitSummary,
  type Position,
} from "./management-rules";
import { ManagementInsightsService } from "./management-insights.service";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
const position = (
  id: string,
  units: number,
  overrides: Partial<Position> = {},
): Position => ({
  branch: { id, name: id },
  product: { id: "sku", name: "Test", reorderLevel: 20, unitsPerPack: 1 },
  available: units,
  eligible: units,
  sold14: 0,
  committed: false,
  incoming: false,
  ...overrides,
});
it("uses weighted gross margin and keeps returns signed", () => {
  expect(
    profitSummary([
      { revenue: "100", cost: "20" },
      { revenue: "900", cost: "780" },
    ]),
  ).toEqual({ revenue: 1000, cost: 800, grossProfit: 200, margin: 20 });
  expect(profitSummary([{ revenue: "0", cost: "0" }]).margin).toBeNull();
  expect(profitSummary([{ revenue: "-2", cost: "-1" }]).grossProfit).toBe(-1);
});
it("aggregates individual tenders and reports pending reconciliation", () => {
  const r = paymentSummary(
    ["0.1", "0.2"].map((revenue) => ({
      methods: [{ method: "card", revenue }],
      freshness: { pendingOfflineCount: 1 },
    })),
  );
  expect(r).toEqual({ methods: [{ method: "card", amount: 0.3 }], pending: 2 });
});
it.each([
  [65, 20],
  [32, 12],
  [20, 0],
])("caps a 20-unit shortage when the donor holds %i", (units, expected) => {
  const results = matchTransfers([
    position("receiver", 0),
    position("donor", units),
  ]);
  expect(results[0]?.quantity ?? 0).toBe(expected);
});
it("does not count a donor's spare units twice", () => {
  const result = matchTransfers([
    position("a", 0),
    position("b", 0),
    position("c", 45),
  ]);
  expect(result.map((s) => s.quantity)).toEqual([20, 5]);
});
it("respects pack multiples, expiry exclusions and donor demand", () => {
  const r = position("a", 0, {
    product: { ...position("a", 0).product, unitsPerPack: 5 },
  });
  expect(
    matchTransfers([r, position("b", 90, { eligible: 50, sold14: 38 })])[0],
  ).toMatchObject({ quantity: 10, surplus: 12 });
});
it("skips open replenishments, committed donors and other receivers", () => {
  expect(
    matchTransfers([position("a", 0, { incoming: true }), position("b", 70)]),
  ).toEqual([]);
  expect(
    matchTransfers([position("a", 0), position("b", 70, { committed: true })]),
  ).toEqual([]);
  expect(matchTransfers([position("a", 0), position("b", 70)], "b")).toEqual(
    [],
  );
});
it("rejects mixed permissions before fetching financials and restricts company invoices to owners", async () => {
  const actor = {
    tenantId: "t",
    branchRoles: [
      { branchId: "a", role: "manager" },
      { branchId: "b", role: "manager" },
    ],
  } as RequestUser;
  const reports = { marginByProduct: jest.fn() };
  const db = {
    branch: {
      findMany: jest.fn().mockResolvedValue([{ id: "a" }, { id: "b" }]),
    },
  };
  const access = {
    resolve: async (_: unknown, id: string) => ({ has: () => id === "a" }),
  };
  const service = new ManagementInsightsService(
    db as never,
    access as never,
    reports as never,
    {} as never,
    {} as never,
  );
  await expect(
    service.read(actor, "a", "branches", "profit"),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    service.read(actor, "a", "branch", "supplierDue"),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    service.read(actor, "x", "branch", "payments"),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    service.read(actor, "a", "other", "profit"),
  ).rejects.toMatchObject({ status: 400 });
  expect(reports.marginByProduct).not.toHaveBeenCalled();
});
