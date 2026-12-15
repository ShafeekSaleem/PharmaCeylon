import { AnalyticsService } from "./analytics.service";
import type { PrismaService } from "../prisma/prisma.service";
import type { StockReadService } from "../inventory/stock/stock-read.service";

it.each([7, 14, 30])(
  "loads two adjacent %i-day sales windows in branch time",
  async (days) => {
    jest.useFakeTimers({ now: new Date("2026-12-11T20:00:00Z") });
    try {
      const date = (offset: number) =>
        new Date(Date.UTC(2026, 11, 11 + offset, 18, 30));
      const key = (offset: number) =>
        new Date(Date.UTC(2026, 11, 12 + offset)).toISOString().slice(0, 10);
      const findMany = jest.fn().mockResolvedValue([
        { soldAt: date(1 - 2 * days), grandTotal: 10 },
        { soldAt: date(-days), grandTotal: 20 },
        { soldAt: date(1 - days), grandTotal: 30 },
        { soldAt: date(0), grandTotal: 12, customerId: "a" },
        { soldAt: date(0), grandTotal: 13, customerId: "a" },
        { soldAt: date(0), grandTotal: 10, customerId: null },
        { soldAt: date(0), grandTotal: 5, customerId: null, status: "refunded" },
      ]);
      const prisma = {
        branch: {
          findFirst: jest
            .fn()
            .mockResolvedValue({ id: "branch", timezone: "Asia/Colombo" }),
        },
        sale: {
          findMany,
          aggregate: jest.fn().mockResolvedValue({
            _sum: { grandTotal: 40 },
            _count: { _all: 1 },
          }),
        },
        goodsReturn: {
          findMany: jest
            .fn()
            .mockResolvedValue([{ createdAt: date(0), amount: 5 }]),
        },
        salePayment: { findMany: jest.fn().mockResolvedValue([]) },
      };
      const service = new AnalyticsService(
        prisma as unknown as PrismaService,
        {} as StockReadService,
      );
      const compared = await service.salesPulse(
        "tenant",
        days,
        "today",
        "branch",
        true,
      );
      expect(findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            tenantId: "tenant",
            branchId: "branch",
            soldAt: { gte: date(1 - 2 * days), lt: date(1) },
          }),
        }),
      );
      expect(compared.salesTrend).toHaveLength(days);
      expect(compared.salesTrend[0]).toMatchObject({
        date: key(1 - days),
        value: 30,
      });
      expect(compared.salesTrend.at(-1)).toMatchObject({
        date: key(0),
        value: 35,
        visits: 2,
        completed: 4,
      });
      expect(compared.previousSalesTrend).toHaveLength(days);
      expect(compared.previousSalesTrend?.[0]).toEqual({
        date: key(1 - 2 * days),
        value: 10,
      });
      expect(compared.previousSalesTrend?.at(-1)).toEqual({
        date: key(-days),
        value: 20,
      });

      const regular = await service.salesPulse(
        "tenant",
        days,
        "today",
        "branch",
      );
      expect(regular).not.toHaveProperty("previousSalesTrend");
      expect(regular.salesTrend.at(-1)).toMatchObject({
        date: key(0),
        value: 40,
      });
    } finally {
      jest.useRealTimers();
    }
  },
);
