import { RefundRequestsService, businessWeekStart } from "./refund-requests.service";

describe("RefundRequestsService decision details (phone Phase 2)", () => {
  const row = {
    id: "r1",
    tenantId: "t1",
    branchId: "b1",
    saleId: "s1",
    requestNumber: "RF-0012",
    status: "prepared",
    lines: [],
    amount: { toFixed: () => "1500.00" },
    refundMethod: null,
    reasonCode: null,
    reason: "Wrong item",
    approvalRequired: true,
    approvalVersion: 1,
    requestedBy: "u1",
    requestedAt: new Date("2026-12-18T04:00:00.000Z"),
    executionApprovalId: null,
    approvedBy: null,
    approvedAt: null,
    executedBy: null,
    executedAt: null,
    goodsReturnId: null,
    cancelledBy: null,
    cancelledAt: null,
    updatedAt: new Date("2026-12-18T04:00:00.000Z"),
  };

  function setup(sale: { soldAt: Date; terminalId: string | null } | null) {
    const prisma = {
      saleRefundRequest: { findFirst: jest.fn().mockResolvedValue(row) },
      appUser: { findMany: jest.fn().mockResolvedValue([]) },
      sale: {
        findMany: jest.fn().mockResolvedValue([{ id: "s1", invoiceNo: "INV-9" }]),
        findFirst: jest.fn().mockResolvedValue(sale),
      },
      managementApproval: { findMany: jest.fn().mockResolvedValue([]) },
      product: { findMany: jest.fn().mockResolvedValue([]) },
      batch: { findMany: jest.fn().mockResolvedValue([]) },
      branch: { findFirst: jest.fn().mockResolvedValue({ timezone: "Asia/Colombo" }) },
      operationalTerminal: { findFirst: jest.fn().mockResolvedValue({ label: "Counter 1" }) },
      $queryRaw: jest.fn().mockResolvedValue([{ n: 3 }]),
    };
    const sales = { refundApprovalThreshold: jest.fn().mockResolvedValue(null) };
    const service = new RefundRequestsService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      sales as never,
      {} as never,
    );
    return { prisma, service };
  }

  beforeEach(() => jest.useFakeTimers().setSystemTime(new Date("2026-12-19T06:00:00.000Z")));
  afterEach(() => jest.useRealTimers());

  it("adds the sale's date, days since and the counter's refunds this week", async () => {
    const { prisma, service } = setup({ soldAt: new Date("2026-12-14T10:00:00.000Z"), terminalId: "term-1" });
    const refund = await service.getOne("t1", "b1", "r1");
    expect(refund).toMatchObject({
      requestNumber: "RF-0012",
      saleSoldAt: "2026-12-14T10:00:00.000Z",
      daysSinceSale: 5,
      counter: { id: "term-1", label: "Counter 1" },
      counterRefundsThisWeek: 3,
      // Monday 14 Dec, Colombo midnight.
      weekStartsAt: "2026-12-13T18:30:00.000Z",
    });
    expect(prisma.sale.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tenantId: "t1", branchId: "b1", id: "s1" } }),
    );
  });

  it("leaves the counter count out for a sale with no counter", async () => {
    const { prisma, service } = setup({ soldAt: new Date("2026-12-19T01:00:00.000Z"), terminalId: null });
    const refund = await service.getOne("t1", "b1", "r1");
    expect(refund).toMatchObject({ daysSinceSale: 0, counter: null, counterRefundsThisWeek: null });
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it("starts the week on Monday in the branch's time zone", () => {
    // Sunday 20 Dec 20:00 UTC is Monday 21 Dec in Colombo.
    expect(businessWeekStart("Asia/Colombo", new Date("2026-12-20T20:00:00.000Z")).toISOString()).toBe(
      "2026-12-20T18:30:00.000Z",
    );
  });
});
