import { AnalyticsService } from "./analytics.service";
import { receivablesByAge } from "../customers/receivables";
import type { PrismaService } from "../prisma/prisma.service";
import type { StockReadService } from "../inventory/stock/stock-read.service";

const invoice = (
  id: string,
  branchId: string | null,
  supplierId: string,
  totalAmount: number,
  paidAmount: number,
  dueDate: string,
) => ({ id, branchId, supplierId, totalAmount, paidAmount, dueDate: new Date(dueDate) });

function setup(invoices: ReturnType<typeof invoice>[]) {
  const findMany = jest.fn().mockResolvedValue(invoices);
  const prisma = {
    branch: { findFirst: jest.fn().mockResolvedValue({ id: "main" }) },
    // creditSaleBalances reads receivables with a raw query; none are open here.
    $queryRaw: jest.fn().mockResolvedValue([]),
    supplierInvoice: { findMany },
    tenant: { findUnique: jest.fn().mockResolvedValue({ timezone: "Asia/Colombo" }) },
  };
  const service = new AnalyticsService(
    prisma as unknown as PrismaService,
    {} as StockReadService,
  );
  return { service, findMany };
}

const invoices = [
  invoice("a", "main", "s1", 1000, 200, "2026-12-01"),
  invoice("b", "main", "s2", 500, 0, "2026-12-20"),
  invoice("c", "kandy", "s3", 9000, 0, "2026-12-01"),
  invoice("d", null, "s4", 300, 0, "2027-02-01"),
];

beforeEach(() => jest.useFakeTimers({ now: new Date("2026-12-18T06:00:00Z") }));
afterEach(() => jest.useRealTimers());

it("counts only the branch's own supplier invoices for one branch", async () => {
  const { service, findMany } = setup(
    invoices.filter((i) => i.branchId === "main" || i.branchId === null),
  );
  const snapshot = await service.financialSnapshot("tenant", "main");

  expect(findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({
        tenantId: "tenant",
        OR: [{ branchId: "main" }, { branchId: null }],
      }),
    }),
  );
  expect(snapshot.scope).toBe("branch");
  expect(snapshot.payablesOutstanding).toBe(1300);
  expect(snapshot.payablesSupplierCount).toBe(2);
  expect(snapshot.payablesInvoiceCount).toBe(2);
  expect(snapshot.payablesDue).toEqual({ overdue: 800, nextSevenDays: 500, later: 0 });
  expect(snapshot.payablesBusinessWide).toEqual({ outstanding: 300, supplierCount: 1 });
});

it("keeps the whole business's supplier invoices without a branch", async () => {
  const { service, findMany } = setup(invoices);
  const snapshot = await service.financialSnapshot("tenant");

  const where = findMany.mock.calls[0][0].where;
  expect(where).not.toHaveProperty("OR");
  expect(snapshot.scope).toBe("tenant");
  expect(snapshot.payablesOutstanding).toBe(10600);
  expect(snapshot.payablesSupplierCount).toBe(4);
  expect(snapshot.payablesBusinessWide).toBeNull();
});

it("splits what customers owe by the age of the credit sale", () => {
  const sale = (soldAt: string, unpaid: number) => ({ soldAt: new Date(soldAt), unpaid });
  expect(
    receivablesByAge(
      [
        sale("2026-12-10T08:00:00Z", 1000),
        sale("2026-11-10T08:00:00Z", 400),
        sale("2026-09-01T08:00:00Z", 250),
        sale("2026-12-01T08:00:00Z", 0),
      ] as never,
      new Date("2026-12-18T06:00:00Z"),
    ),
  ).toEqual({ under30: 1000, from30To60: 400, over60: 250 });
});

it("includes the age split in the snapshot", async () => {
  const { service } = setup([]);
  const snapshot = await service.financialSnapshot("tenant");
  expect(snapshot.receivablesAge).toEqual({ under30: 0, from30To60: 0, over60: 0 });
});
