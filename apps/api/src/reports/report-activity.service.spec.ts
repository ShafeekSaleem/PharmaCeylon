import {
  hasAnyReportActivity,
  ReportActivityService,
} from "./report-activity.service";

function serviceWith(rows: {
  sale?: unknown;
  ledger?: unknown;
  order?: unknown;
}) {
  const prisma = {
    sale: { findFirst: jest.fn().mockResolvedValue(rows.sale ?? null) },
    stockLedger: {
      findFirst: jest.fn().mockResolvedValue(rows.ledger ?? null),
    },
    purchaseOrder: {
      findFirst: jest.fn().mockResolvedValue(rows.order ?? null),
    },
  };
  return { prisma, service: new ReportActivityService(prisma as never) };
}

describe("ReportActivityService", () => {
  it("reports nothing recorded for a new pharmacy", async () => {
    const { service } = serviceWith({});
    const activity = await service.activity("t-1", "b-1");
    expect(activity).toEqual({ sales: false, stock: false, purchases: false });
    expect(hasAnyReportActivity(activity)).toBe(false);
  });

  it("counts opening stock alone as something to report on", async () => {
    const { service } = serviceWith({ ledger: { id: "l-1" } });
    const activity = await service.activity("t-1", "b-1");
    expect(activity).toEqual({ sales: false, stock: true, purchases: false });
    expect(hasAnyReportActivity(activity)).toBe(true);
  });

  it("scopes every probe to the tenant, and to the branch unless it is the whole pharmacy", async () => {
    const { prisma, service } = serviceWith({ sale: { id: "s-1" } });
    await service.activity("t-1", "b-1");
    for (const model of [
      prisma.sale,
      prisma.stockLedger,
      prisma.purchaseOrder,
    ]) {
      expect(model.findFirst).toHaveBeenCalledWith({
        where: { tenantId: "t-1", branchId: "b-1" },
        select: { id: true },
      });
    }
    await service.activity("t-1", null);
    expect(prisma.sale.findFirst).toHaveBeenLastCalledWith({
      where: { tenantId: "t-1" },
      select: { id: true },
    });
  });
});
