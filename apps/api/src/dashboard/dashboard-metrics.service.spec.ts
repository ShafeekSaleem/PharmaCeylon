import { DashboardMetricsService } from "./dashboard-metrics.service";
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
