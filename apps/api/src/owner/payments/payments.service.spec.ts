import { ForbiddenException } from "@nestjs/common";
import { Prisma, RoleName } from "@prisma/client";
import type { RequestUser } from "../../security/interfaces/authenticated-request.interface";
import { OwnerPaymentsService } from "./payments.service";

const user = (role: RoleName): RequestUser => ({
  userId: "u1",
  tenantId: "t1",
  email: "owner@example.com",
  fullName: "Owner",
  authMethod: "bearer",
  branchRoles: [{ branchId: "b1", role, roleId: null }],
});

// Saturday 19 December 2026, 10:00 in Colombo.
const NOW = new Date("2026-12-19T04:30:00Z");
const d = (value: string | number) => new Prisma.Decimal(value);

function invoice(id: string, supplier: string, due: string, total: number, paid = 0, extra = {}) {
  return {
    id,
    invoiceNumber: `INV-${id}`,
    source: "supplier",
    branchId: "b1",
    dueDate: new Date(`${due}T00:00:00Z`),
    totalAmount: d(total),
    paidAmount: d(paid),
    supplier: { id: supplier, name: supplier === "s1" ? "Hemas" : "Emar" },
    ...extra,
  };
}

function setup(rows: object[]) {
  const prisma = {
    tenant: { findUnique: jest.fn().mockResolvedValue({ timezone: "Asia/Colombo" }) },
    branch: { findMany: jest.fn().mockResolvedValue([{ id: "b1", name: "Kandy", timezone: "Asia/Colombo" }]) },
    supplierInvoice: { findMany: jest.fn().mockResolvedValue(rows) },
    supplierDebitNote: {
      aggregate: jest.fn().mockResolvedValue({ _sum: { amount: d(500), appliedAmount: d(200) } }),
    },
  };
  return { prisma, service: new OwnerPaymentsService(prisma as never) };
}

describe("OwnerPaymentsService", () => {
  it("is for owners only", async () => {
    const { service } = setup([]);
    await expect(service.read(user(RoleName.manager), null, NOW)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it("splits what is owed into overdue, this week and later, per supplier", async () => {
    const { service, prisma } = setup([
      invoice("1", "s1", "2026-12-10", 1000, 400),
      invoice("2", "s1", "2026-12-19", 300),
      invoice("3", "s2", "2026-12-25", 200),
      invoice("4", "s2", "2026-12-26", 800),
      invoice("5", "s2", "2026-12-01", 100, 100),
      invoice("6", "s1", "2026-12-18", 50, 0, { source: "system", branchId: null }),
    ]);
    const result = await service.read(user(RoleName.owner), null, NOW);
    expect(result.todayKey).toBe("2026-12-19");
    expect(result.weekEndKey).toBe("2026-12-25");
    expect(result.totals).toEqual({ overdue: 650, dueThisWeek: 500, later: 800, openCredits: 300 });
    expect(result.suppliers.map((supplier) => supplier.name)).toEqual(["Hemas", "Emar"]);
    const [hemas, emar] = result.suppliers;
    expect(hemas).toMatchObject({ overdue: 650, dueThisWeek: 300, later: 0 });
    expect(hemas.invoices[0]).toMatchObject({ invoiceNumber: "INV-1", balance: 600, overdueDays: 9 });
    expect(hemas.invoices.find((row) => row.id === "6")).toMatchObject({
      awaitingInvoice: true,
      branchName: null,
      overdueDays: 1,
    });
    expect(emar).toMatchObject({ overdue: 0, dueThisWeek: 200, later: 800 });
    // A fully paid row is left out.
    expect(emar.invoices.map((row) => row.id)).toEqual(["3", "4"]);
    expect(prisma.supplierInvoice.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: "t1",
          OR: [{ branchId: { in: ["b1"] } }, { branchId: null }],
        }),
      }),
    );
  });

  it("narrows to the picked branch", async () => {
    const { service, prisma } = setup([]);
    await service.read(user(RoleName.owner), "b1", NOW);
    expect(prisma.branch.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ id: { in: ["b1"] } }) }),
    );
  });
});
