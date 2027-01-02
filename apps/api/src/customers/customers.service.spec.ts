import { BadRequestException, NotFoundException } from "@nestjs/common";
import { CustomersService } from "./customers.service";

function balance(row: { saleId: string; customerId?: string; invoiceNo?: string; credit: string; paid: string; soldAt?: Date }) {
  return {
    customerId: "cust-1",
    branchId: "b1",
    invoiceNo: row.saleId.toUpperCase(),
    soldAt: new Date("2026-12-01"),
    ...row,
  };
}

describe("CustomersService", () => {
  let prisma: any;
  let service: CustomersService;

  const customer = {
    id: "cust-1",
    fullName: "Priya Fernando",
    phone: "0771234567",
    email: "priya@example.lk",
    address: null,
    notes: null,
    isActive: true,
    createdAt: new Date("2026-01-05T00:00:00Z"),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    prisma = {
      customer: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(customer),
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      $queryRaw: jest.fn().mockResolvedValue([]),
      // The no-end-date rule is off unless a test turns it on.
      tenant: {
        findUnique: jest.fn().mockResolvedValue({
          timezone: "Asia/Colombo",
          settings: { prescriptionValidityMonths: 0 },
        }),
      },
      sale: {
        groupBy: jest.fn().mockResolvedValue([]),
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        aggregate: jest
          .fn()
          .mockResolvedValue({ _sum: { grandTotal: null }, _count: 0 }),
      },
      prescription: {
        findMany: jest.fn().mockResolvedValue([]),
        groupBy: jest.fn().mockResolvedValue([]),
      },
      customerPayment: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    service = new CustomersService(prisma as never);
  });

  describe("list", () => {
    it("scopes to the tenant and pages the results", async () => {
      await service.list("t1", { page: 3, pageSize: 25 });

      const args = prisma.customer.findMany.mock.calls[0][0];
      expect(args.where.tenantId).toBe("t1");
      expect(args.skip).toBe(50);
      expect(args.take).toBe(25);
    });

    it("shows deactivated customers by default, unlike the POS picker", async () => {
      await service.list("t1", {});

      const args = prisma.customer.findMany.mock.calls[0][0];
      expect(args.where.isActive).toBeUndefined();
    });

    it.each([
      ["active", true],
      ["inactive", false],
    ])("filters to %s when asked", async (status, expected) => {
      await service.list("t1", { status });

      expect(prisma.customer.findMany.mock.calls[0][0].where.isActive).toBe(
        expected,
      );
    });

    it("searches name, phone and email together", async () => {
      await service.list("t1", { q: "  priya " });

      const or = prisma.customer.findMany.mock.calls[0][0].where.OR;
      expect(or).toHaveLength(3);
      // Trimmed, so a stray space from the search box doesn't miss everything.
      expect(or[0].fullName.contains).toBe("priya");
    });

    it("adds last visit, spend and active prescriptions for the page, tenant-scoped", async () => {
      prisma.customer.findMany.mockResolvedValue([
        { ...customer, _count: { sales: 3, prescriptions: 2 } },
        { ...customer, id: "cust-2", _count: { sales: 0, prescriptions: 0 } },
      ]);
      prisma.sale.groupBy.mockResolvedValue([
        {
          customerId: "cust-1",
          _max: { soldAt: new Date("2026-12-07T05:00:00Z") },
          _sum: { grandTotal: { toFixed: () => "12500.00" } },
        },
      ]);
      prisma.prescription.groupBy.mockResolvedValueOnce([
        { customerId: "cust-1", _count: { _all: 2 }, _min: { validUntil: new Date("2026-12-15") } },
      ]);

      const { items } = await service.list("t1", {});

      const saleArgs = prisma.sale.groupBy.mock.calls[0][0];
      expect(saleArgs.where).toEqual({ tenantId: "t1", customerId: { in: ["cust-1", "cust-2"] }, status: "posted" });
      const rxArgs = prisma.prescription.groupBy.mock.calls[0][0];
      expect(rxArgs.where.tenantId).toBe("t1");
      expect(rxArgs.where.AND).toEqual([{ cancelledAt: null }, { OR: [{ validUntil: { gte: expect.any(Date) } }, { validUntil: null }] }]);
      expect(items[0]).toMatchObject({
        spend: "12500.00",
        activePrescriptions: 2,
        lastVisitAt: new Date("2026-12-07T05:00:00Z"),
        nextPrescriptionEnd: new Date("2026-12-15"),
      });
      expect(items[1]).toMatchObject({ spend: "0.00", activePrescriptions: 0, lastVisitAt: null });
    });

    it("adds what each customer owes on account and counts who owes (#365)", async () => {
      prisma.customer.findMany.mockResolvedValue([
        { ...customer, _count: { sales: 3, prescriptions: 0 } },
        { ...customer, id: "cust-2", _count: { sales: 1, prescriptions: 0 } },
      ]);
      prisma.$queryRaw.mockResolvedValueOnce([
        balance({ saleId: "s1", customerId: "cust-1", credit: "1000.00", paid: "0.00" }),
        balance({ saleId: "s2", customerId: "cust-1", credit: "1500.00", paid: "650.00" }),
        // Paid in full: owes nothing on it.
        balance({ saleId: "s3", customerId: "cust-2", credit: "400.00", paid: "400.00" }),
      ]);

      const res = await service.list("t1", {});

      // Tenant-scoped raw query: the tenant id is a bound parameter, never spliced in.
      expect(prisma.$queryRaw.mock.calls[0].slice(1)).toContain("t1");
      expect(res.items[0].owes).toBe("1850.00");
      expect(res.items[1].owes).toBe("0.00");
      expect(res.owesCount).toBe(1);
      expect(res.owesTotal).toBe("1850.00");
    });

    it("filters to customers who owe money", async () => {
      prisma.$queryRaw.mockResolvedValueOnce([
        balance({ saleId: "s1", customerId: "cust-1", credit: "1850.00", paid: "0.00" }),
        balance({ saleId: "s9", customerId: "cust-9", credit: "20.00", paid: "0.00" }),
        balance({ saleId: "s5", customerId: "cust-5", credit: "300.00", paid: "300.00" }),
      ]);

      await service.list("t1", { status: "owes" });

      const where = prisma.customer.findMany.mock.calls[0][0].where;
      expect(where.id).toEqual({ in: ["cust-1", "cust-9"] });
      expect(where.isActive).toBeUndefined();
    });

    it("counts each status tab under the same search and rewards filter, whatever tab is open", async () => {
      prisma.$queryRaw.mockResolvedValueOnce([
        balance({ saleId: "s1", customerId: "cust-1", credit: "1850.00", paid: "0.00" }),
      ]);
      prisma.customer.count.mockImplementation(({ where }: { where: any }) =>
        Promise.resolve(where.AND ? 1 : where.isActive === true ? 21 : where.isActive === false ? 2 : 99),
      );

      const res = await service.list("t1", { q: "priya", status: "inactive" });

      expect(res.total).toBe(2);
      expect(res.views).toEqual({ all: 23, owes: 1, refill: 1, active: 21, inactive: 2 });
      for (const [args] of prisma.customer.count.mock.calls) {
        const where = args.where.AND ? args.where.AND[0] : args.where;
        expect(where.tenantId).toBe("t1");
      }
      // Every count follows the search, except the header's refills, which are for the whole pharmacy.
      const searched = prisma.customer.count.mock.calls.filter(
        ([args]: [{ where: any }]) => (args.where.AND ? args.where.AND[0] : args.where).OR?.length === 3,
      );
      expect(searched).toHaveLength(prisma.customer.count.mock.calls.length - 1);
    });

    it("finds refills due within two weeks of today in the pharmacy's own time zone", async () => {
      // 20:00 UTC on 31 Dec is already 1 Jan in Colombo.
      const res = await service.list("t1", { status: "refill" }, new Date("2026-12-31T20:00:00Z"));

      expect(prisma.customer.findMany.mock.calls[0][0].where.isActive).toBe(true);
      expect(prisma.customer.findMany.mock.calls[0][0].where.prescriptions).toEqual({
        some: { AND: [{ cancelledAt: null }, { validUntil: { gte: new Date("2027-01-01"), lte: new Date("2027-01-15") } }] },
      });
      expect(res.refillDue).toEqual({ count: 0, by: "2027-01-15" });
    });

    it("keeps the Filter menu's choices together with the chip and the search", async () => {
      const now = new Date("2027-01-01T06:00:00Z");
      prisma.$queryRaw.mockResolvedValueOnce([
        balance({ saleId: "s1", customerId: "cust-1", credit: "100.00", paid: "0.00", soldAt: new Date("2026-09-01") }),
        balance({ saleId: "s2", customerId: "cust-2", credit: "100.00", paid: "0.00", soldAt: new Date("2026-12-20") }),
      ]);

      await service.list("t1", { q: "priya", status: "owes", owes: "over90", lastVisit: "over90", prescriptions: "none" }, now);

      const where = prisma.customer.findMany.mock.calls[0][0].where;
      expect(where.OR).toHaveLength(3);
      expect(where.id).toEqual({ in: ["cust-1", "cust-2"] });
      expect(where.AND).toEqual([
        { id: { in: ["cust-1"] } },
        {
          sales: {
            some: { status: "posted" },
            none: { status: "posted", soldAt: { gte: new Date("2026-10-03T06:00:00Z") } },
          },
        },
        { prescriptions: { none: { AND: [{ cancelledAt: null }, { OR: [{ validUntil: { gte: new Date("2027-01-01") } }, { validUntil: null }] }] } } },
      ]);
    });

    it("sorts by what they owe across every page, with people who owe nothing last either way", async () => {
      const people = ["cust-1", "cust-2", "cust-3"].map((id) => ({ ...customer, id, _count: { sales: 0, prescriptions: 0 } }));
      prisma.customer.findMany.mockImplementation(({ where, select }: { where: any; select: any }) =>
        Promise.resolve(select.fullName ? people.filter((c) => where.id.in.includes(c.id)) : people.map(({ id }) => ({ id }))),
      );
      const owed = [
        balance({ saleId: "s1", customerId: "cust-1", credit: "50.00", paid: "0.00" }),
        balance({ saleId: "s3", customerId: "cust-3", credit: "900.00", paid: "0.00" }),
      ];
      const order = async (dir: string, page = 1, pageSize = 25) => {
        prisma.$queryRaw.mockResolvedValueOnce(owed);
        return (await service.list("t1", { sort: "owes", dir, page, pageSize })).items.map((c) => c.id);
      };

      expect(await order("desc")).toEqual(["cust-3", "cust-1", "cust-2"]);
      expect(await order("asc")).toEqual(["cust-1", "cust-3", "cust-2"]);
      expect(await order("desc", 2, 2)).toEqual(["cust-2"]);
    });

    it("skips the activity queries for an empty page", async () => {
      await service.list("t1", {});
      expect(prisma.sale.groupBy).not.toHaveBeenCalled();
    });

    it("caps the page size so a crafted request can't dump the directory", async () => {
      await service.list("t1", { pageSize: 5000 });

      expect(prisma.customer.findMany.mock.calls[0][0].take).toBe(100);
    });
  });

  describe("getProfile", () => {
    it("pulls history across every branch, not just the active one", async () => {
      await service.getProfile("t1", "cust-1");

      expect(prisma.sale.findMany.mock.calls[0][0].where).toEqual({
        tenantId: "t1",
        customerId: "cust-1",
      });
      expect(prisma.prescription.findMany.mock.calls[0][0].where).toEqual({
        tenantId: "t1",
        customerId: "cust-1",
      });
    });

    it("says how many purchases and prescriptions there are in all, not just the ones it lists", async () => {
      prisma.customer.findFirst
        .mockResolvedValueOnce(customer)
        .mockResolvedValueOnce({ creditAllowed: false, creditLimit: null, _count: { sales: 44, prescriptions: 3 } });

      const result = await service.getProfile("t1", "cust-1");

      expect(result.counts).toEqual({ purchases: 44, prescriptions: 3 });
    });

    it("counts only posted sales toward lifetime value", async () => {
      await service.getProfile("t1", "cust-1");

      expect(prisma.sale.aggregate.mock.calls[0][0].where.status).toBe("posted");
    });

    it("reports a zero lifetime value rather than null for a new customer", async () => {
      const result = await service.getProfile("t1", "cust-1");

      expect(result.stats.lifetimeValue).toBe("0.00");
      expect(result.stats.lastPurchaseAt).toBeNull();
    });

    it("adds the customer's credit sales with what was paid on each, newest first, and what is left", async () => {
      const { Prisma } = await import("@prisma/client");
      prisma.$queryRaw.mockResolvedValueOnce([
        balance({ saleId: "s1", invoiceNo: "INV-1", credit: "2000.00", paid: "2000.00", soldAt: new Date("2026-11-01") }),
        balance({ saleId: "s2", invoiceNo: "INV-2", credit: "3500.00", paid: "1000.00", soldAt: new Date("2026-12-01") }),
        // Refunded back to credit in full: nothing was ever owed on it.
        balance({ saleId: "s3", invoiceNo: "INV-3", credit: "0.00", paid: "0.00", soldAt: new Date("2026-12-02") }),
      ]);
      prisma.sale.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([
        { id: "s2", status: "posted", grandTotal: new Prisma.Decimal("5000.00"), branch: { name: "Matale" } },
        { id: "s1", status: "posted", grandTotal: new Prisma.Decimal("2000.00"), branch: { name: "Matale" } },
      ]);
      prisma.customer.findFirst
        .mockResolvedValueOnce(customer)
        .mockResolvedValueOnce({ creditAllowed: true, creditLimit: new Prisma.Decimal("10000.00") });

      const result = await service.getProfile("t1", "cust-1");

      // Tenant-scoped raw query: the tenant and customer ids are bound parameters.
      expect(prisma.$queryRaw.mock.calls[0].slice(1)).toEqual(expect.arrayContaining(["t1"]));
      expect(result.account).toMatchObject({
        owes: "2500.00",
        creditAllowed: true,
        creditLimit: "10000.00",
        creditSaleCount: 2,
        creditSales: [
          { id: "s2", invoiceNo: "INV-2", creditAmount: "3500.00", paidAmount: "1000.00", unpaidAmount: "2500.00", branch: { name: "Matale" } },
          { id: "s1", invoiceNo: "INV-1", creditAmount: "2000.00", paidAmount: "2000.00", unpaidAmount: "0.00" },
        ],
      });
    });

    it("splits what they owe by age, and gives the last payment that stands", async () => {
      const { Prisma } = await import("@prisma/client");
      const now = new Date("2027-01-01T06:00:00Z");
      prisma.$queryRaw.mockResolvedValueOnce([
        balance({ saleId: "s1", credit: "1000.00", paid: "250.00", soldAt: new Date("2026-08-27") }),
        balance({ saleId: "s2", credit: "808.00", paid: "0.00", soldAt: new Date("2026-09-06") }),
        balance({ saleId: "s3", credit: "900.00", paid: "0.00", soldAt: new Date("2026-11-25") }),
        balance({ saleId: "s4", credit: "500.00", paid: "500.00", soldAt: new Date("2026-08-01") }),
      ]);
      prisma.customerPayment.findFirst.mockResolvedValue({
        amount: new Prisma.Decimal("750"),
        createdAt: new Date("2026-12-05"),
      });

      const { account } = await service.getProfile("t1", "cust-1", 20, now);

      expect(account.unpaidByAge).toEqual({
        d0_30: { amount: "0.00", sales: 0 },
        d31_60: { amount: "900.00", sales: 1 },
        d61_90: { amount: "0.00", sales: 0 },
        d90_plus: { amount: "1558.00", sales: 2 },
      });
      expect(account.lastPayment).toEqual({ amount: "750.00", paidAt: new Date("2026-12-05") });
      expect(prisma.customerPayment.findFirst.mock.calls[0][0].where).toEqual({
        tenantId: "t1",
        customerId: "cust-1",
        voidedAt: null,
      });
    });

    it("404s for a customer in another tenant", async () => {
      prisma.customer.findFirst.mockResolvedValue(null);

      await expect(service.getProfile("t1", "cust-9")).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe("purchases", () => {
    it("pages everything the customer bought, newest first, tenant-scoped", async () => {
      prisma.sale.count.mockResolvedValue(44);

      const res = await service.purchases("t1", "cust-1", { page: 3, pageSize: 10 });

      const args = prisma.sale.findMany.mock.calls[0][0];
      expect(args.where).toEqual({ tenantId: "t1", customerId: "cust-1" });
      expect(args.skip).toBe(20);
      expect(args.take).toBe(10);
      expect(res).toMatchObject({ total: 44, page: 3, pageSize: 10 });
    });

    it("404s for a customer in another tenant", async () => {
      prisma.customer.findFirst.mockResolvedValue(null);

      await expect(service.purchases("t1", "cust-9")).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.sale.findMany).not.toHaveBeenCalled();
    });
  });

  describe("update", () => {
    it("applies only the fields that were sent", async () => {
      await service.update("t1", "cust-1", { fullName: "  Priya Silva  " });

      expect(prisma.customer.updateMany.mock.calls[0][0].data).toEqual({
        fullName: "Priya Silva",
      });
    });

    it("clears a field when an empty string is sent", async () => {
      await service.update("t1", "cust-1", { email: "" });

      expect(prisma.customer.updateMany.mock.calls[0][0].data).toEqual({
        email: null,
      });
    });

    it("rejects a phone that belongs to someone else", async () => {
      prisma.customer.findFirst
        .mockResolvedValueOnce(customer) // the getOne existence check
        .mockResolvedValueOnce({ id: "cust-2", fullName: "Nimal Perera" });

      await expect(
        service.update("t1", "cust-1", { phone: "0777654321" }),
      ).rejects.toThrow(/already belongs to Nimal Perera/);
      expect(prisma.customer.updateMany).not.toHaveBeenCalled();
    });

    it("allows a customer to keep their own phone number", async () => {
      // The clash lookup excludes the row being edited, so re-saving an
      // unchanged profile must not trip over itself.
      prisma.customer.findFirst
        .mockResolvedValueOnce(customer)
        .mockResolvedValueOnce(null);

      await service.update("t1", "cust-1", { phone: customer.phone });

      const clashWhere = prisma.customer.findFirst.mock.calls[1][0].where;
      expect(clashWhere.id).toEqual({ not: "cust-1" });
    });

    it("deactivates without touching anything else", async () => {
      await service.update("t1", "cust-1", { isActive: false });

      expect(prisma.customer.updateMany.mock.calls[0][0].data).toEqual({
        isActive: false,
      });
    });

    it("404s for a customer in another tenant", async () => {
      prisma.customer.findFirst.mockResolvedValue(null);

      await expect(
        service.update("t1", "cust-9", { fullName: "Nope" }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe("create", () => {
    it("rejects a duplicate phone with the existing owner's name", async () => {
      prisma.customer.findFirst.mockResolvedValue({
        id: "cust-2",
        fullName: "Nimal Perera",
      });

      await expect(
        service.create("t1", { fullName: "Priya", phone: "0771234567" }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});
