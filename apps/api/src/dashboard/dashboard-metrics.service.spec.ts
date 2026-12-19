import { DashboardMetricsService, dailyTargetFor } from "./dashboard-metrics.service";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";

it("counts all controlled-stock exceptions and deduplicates overlapping low/expiry signals", async () => {
  const products = Array.from({ length: 35 }, (_, n) => ({
    id: `p-${n}`,
    reorderLevel: 2,
    isControlled: true,
  }));
  const productTotals = jest.fn().mockResolvedValue(
    new Map(
      products.map((p, n) => [
        p.id,
        {
          available: n < 30 ? 1 : 0,
          nearExpiryBatchCount: n < 10 ? 3 : 0,
          expiredBatchCount: n < 5 ? 1 : 0,
        },
      ]),
    ),
  );
  const prisma = {
    branch: {
      findFirst: jest.fn().mockResolvedValue({ timezone: "Asia/Colombo" }),
    },
    product: { findMany: jest.fn().mockResolvedValue(products) },
  };
  const service = new DashboardMetricsService(
    prisma as never,
    { productTotals } as never,
  );
  const result = await service.stockMetrics(
    { tenantId: "tenant" } as RequestUser,
    "branch",
  );
  expect(result).toEqual({
    low: 30,
    out: 5,
    controlledLow: 35,
    controlledNearExpiry: 10,
    controlledAttention: 35,
  });
  expect(prisma.product.findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({ tenantId: "tenant", isActive: true }),
    }),
  );
});

describe("DashboardMetricsService.performanceToday", () => {
  const user = { tenantId: "tenant" } as RequestUser;

  afterEach(() => jest.useRealTimers());

  it("rejects branches absent from the active tenant scope with 404", async () => {
    const findFirst = jest.fn().mockResolvedValue(null);
    const queryRaw = jest.fn();
    const service = new DashboardMetricsService(
      { branch: { findFirst }, $queryRaw: queryRaw } as never,
      {} as never,
    );
    await expect(service.performanceToday(user, "branch")).rejects.toMatchObject({ status: 404 });
    expect(findFirst).toHaveBeenCalledWith({
      where: { tenantId: "tenant", id: "branch", isActive: true },
      select: { timezone: true },
    });
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it.each([
    {
      timezone: "Asia/Colombo", now: "2026-12-10T21:00:00Z",
      start: "2026-12-10T18:30:00Z", previousStart: "2026-12-09T18:30:00Z",
      previousEnd: "2026-12-09T21:00:00Z",
    },
    {
      // March 8 has only 23 hours in New York. At 23:30 on March 9, the
      // elapsed comparison must stop at midnight and exclude today's sales.
      timezone: "America/New_York", now: "2026-03-10T03:30:00Z",
      start: "2026-03-09T04:00:00Z", previousStart: "2026-03-08T05:00:00Z",
      previousEnd: "2026-03-09T04:00:00Z",
    },
  ])("uses $timezone business-day bounds and clamps the comparison", async (fixture) => {
    jest.useFakeTimers({ now: new Date(fixture.now) });
    const queryRaw = jest.fn().mockResolvedValue([{
      sales: 0, previousSales: 0, completed: 0, previousCompleted: 0,
    }]);
    const service = new DashboardMetricsService({
      branch: { findFirst: jest.fn().mockResolvedValue({ timezone: fixture.timezone }) },
      branchMonthlyTarget: { findFirst: jest.fn().mockResolvedValue(null) },
      $queryRaw: queryRaw,
    } as never, {} as never);

    await service.performanceToday(user, "branch");
    // Query bindings in order: two event-source windows followed by the
    // current-day and prior-day boundaries for amount and transaction counts.
    const [, ...values] = queryRaw.mock.calls[0];
    expect(values).toEqual([
      "tenant", "branch", new Date(fixture.previousStart), new Date(fixture.now),
      "tenant", "branch", new Date(fixture.previousStart), new Date(fixture.now),
      new Date(fixture.start), new Date(fixture.previousEnd),
      new Date(fixture.start), new Date(fixture.previousEnd),
    ]);
  });
});

describe("sales targets (phone Today, phase 2)", () => {
  const owner = {
    tenantId: "tenant",
    userId: "u",
    branchRoles: [{ branchId: "branch", role: "owner" }],
  } as unknown as RequestUser;
  const cashier = {
    tenantId: "tenant",
    userId: "u",
    branchRoles: [{ branchId: "branch", role: "cashier" }],
  } as unknown as RequestUser;
  const emptyResult = {
    days: [],
    hourly: [],
    payments: [],
    products: [],
    staff: [],
    holds: { count: 0, value: 0, pharmacist: 0 },
    refunds: { count: 0, total: 0 },
  };

  afterEach(() => jest.useRealTimers());

  it("spreads the month's target over the days of that month", () => {
    expect(dailyTargetFor(null, "2026-12-19")).toBeNull();
    expect(dailyTargetFor(31_000, "2026-12-19")).toBe(1000);
    expect(dailyTargetFor(28_000, "2026-02-03")).toBe(1000);
    expect(dailyTargetFor(29_000, "2028-02-03")).toBe(1000);
  });

  function salesService(target: { targetAmount: number } | null) {
    const findTarget = jest.fn().mockResolvedValue(target);
    const service = new DashboardMetricsService(
      {
        branch: { findFirst: jest.fn().mockResolvedValue({ timezone: "Asia/Colombo" }) },
        branchMonthlyTarget: { findFirst: findTarget },
        $queryRaw: jest.fn().mockResolvedValue([emptyResult]),
      } as never,
      {} as never,
    );
    return { service, findTarget };
  }

  it("adds the branch's daily and monthly targets to sales-metrics", async () => {
    jest.useFakeTimers({ now: new Date("2026-12-19T06:00:00Z") });
    const { service, findTarget } = salesService({ targetAmount: 310_000 });
    const result = await service.sales(owner, "branch");
    expect(result.targets).toEqual({ daily: 10_000, monthly: 310_000 });
    expect(findTarget).toHaveBeenCalledWith({
      where: { tenantId: "tenant", branchId: "branch", yearMonth: "2026-12" },
      select: { targetAmount: true },
    });
  });

  it("gives null targets when the branch has none, and none at all on a cashier's own figures", async () => {
    jest.useFakeTimers({ now: new Date("2026-12-19T06:00:00Z") });
    const none = salesService(null);
    expect((await none.service.sales(owner, "branch")).targets).toEqual({
      daily: null,
      monthly: null,
    });
    const personal = salesService({ targetAmount: 310_000 });
    const result = await personal.service.sales(cashier, "branch");
    expect(result.scope).toBe("personal");
    expect(result.targets).toBeNull();
    expect(personal.findTarget).not.toHaveBeenCalled();
  });

  function performanceService(target: { targetAmount: number } | null) {
    const queryRaw = jest
      .fn()
      .mockResolvedValueOnce([{ sales: 500, previousSales: 0, completed: 2, previousCompleted: 0 }])
      .mockResolvedValueOnce([{ sales: 42_000 }]);
    const service = new DashboardMetricsService(
      {
        branch: { findFirst: jest.fn().mockResolvedValue({ timezone: "Asia/Colombo" }) },
        branchMonthlyTarget: { findFirst: jest.fn().mockResolvedValue(target) },
        $queryRaw: queryRaw,
      } as never,
      {} as never,
    );
    return { service, queryRaw };
  }

  it("reads the month's sales for performance-today only when asked and a target is set", async () => {
    jest.useFakeTimers({ now: new Date("2026-12-19T06:00:00Z") });
    const plain = performanceService({ targetAmount: 310_000 });
    const without = await plain.service.performanceToday(owner, "branch");
    expect(without).not.toHaveProperty("monthSales");
    expect(plain.queryRaw).toHaveBeenCalledTimes(1);

    const withMonth = performanceService({ targetAmount: 310_000 });
    const result = await withMonth.service.performanceToday(owner, "branch", { month: true });
    expect(result).toMatchObject({ dailyTarget: 10_000, monthlyTarget: 310_000, monthSales: 42_000 });
    // The month starts at midnight on the 1st in Colombo (UTC+5:30).
    expect(withMonth.queryRaw.mock.calls[1]).toContainEqual(new Date("2026-11-30T18:30:00Z"));

    const noTarget = performanceService(null);
    const empty = await noTarget.service.performanceToday(owner, "branch", { month: true });
    expect(empty).toMatchObject({ dailyTarget: null, monthlyTarget: null, monthSales: null });
    expect(noTarget.queryRaw).toHaveBeenCalledTimes(1);
  });
});
