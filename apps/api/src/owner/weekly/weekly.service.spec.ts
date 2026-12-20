import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { RoleName } from "@prisma/client";
import type { RequestUser } from "../../security/interfaces/authenticated-request.interface";
import { mondayOf, OwnerWeeklyService, shiftDateKey } from "./weekly.service";

const caller = (role: RoleName): RequestUser => ({
  userId: "u1",
  tenantId: "t1",
  email: "o@example.com",
  fullName: "Owner",
  authMethod: "bearer",
  branchRoles: [
    { branchId: "b1", role, roleId: null },
    { branchId: "b2", role, roleId: null },
  ],
});

/** Sunday 20 December 2026, 11:30 in Colombo: the week of 14 December is still running. */
const NOW = new Date("2026-12-20T06:00:00Z");
/** Monday 7 December 2026, 00:00 in Colombo. */
const DEFAULT_WEEK_FROM = new Date("2026-12-06T18:30:00.000Z");

const sqlOf = (call: unknown[]) => (call[0] as TemplateStringsArray).join("?");

function setup(
  grants: Record<string, string[]>,
  marginRow: { revenue: number; cost: number } = { revenue: 1000.004, cost: 600 },
) {
  const prisma = {
    tenant: { findUnique: jest.fn().mockResolvedValue({ timezone: "Asia/Colombo" }) },
    branch: {
      findMany: jest.fn().mockResolvedValue([
        { id: "b1", name: "Kandy", timezone: "Asia/Colombo" },
        { id: "b2", name: "Matale", timezone: "Asia/Colombo" },
      ]),
    },
    $queryRaw: jest.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join("?");
      if (sql.includes("batch_stock")) {
        return [
          {
            product_id: "p3",
            name: "Cetirizine",
            strength: "10mg",
            on_hand: 120,
            value: 4000.004,
            last_sold_at: new Date("2026-11-01T20:00:00Z"),
          },
          { product_id: "p4", name: "Zinc syrup", strength: null, on_hand: 6, value: 900, last_sold_at: null },
        ];
      }
      if (sql.includes("GROUP BY t.product_id")) {
        return [
          { product_id: "p1", name: "Panadol 500mg", strength: "500mg", units: 40, revenue: 2400 },
          { product_id: "p2", name: "Amoxicillin", strength: "250mg", units: 12, revenue: 1800.5 },
        ];
      }
      if (sql.includes("cost_price")) return [marginRow];
      const [, branchId, from] = values as [string, string, Date];
      const thisWeek = from.getTime() === DEFAULT_WEEK_FROM.getTime();
      if (branchId === "b1") return [thisWeek ? { total: 112000.004, count: 41 } : { total: 100000, count: 38 }];
      return [thisWeek ? { total: 50000, count: 20 } : { total: 0, count: 0 }];
    }),
  };
  const access = {
    resolve: jest.fn(async (_user: RequestUser, branchId: string) => ({
      has: (key: string) => (grants[branchId] ?? []).includes(key),
    })),
  };
  return { prisma, service: new OwnerWeeklyService(prisma as never, access as never) };
}

describe("week keys", () => {
  it("finds the Monday and moves across months", () => {
    expect(mondayOf("2026-12-20")).toBe("2026-12-14");
    expect(mondayOf("2026-12-14")).toBe("2026-12-14");
    expect(mondayOf("2027-01-01")).toBe("2026-12-28");
    expect(shiftDateKey("2026-12-28", 7)).toBe("2027-01-04");
  });
});

describe("OwnerWeeklyService", () => {
  it("is for owners and managers", async () => {
    await expect(
      setup({}).service.read(caller(RoleName.cashier), null, undefined, NOW),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("shows the last complete week by default, with margin only where costs may be seen", async () => {
    const { service, prisma } = setup({
      b1: ["reports.view", "costs.view", "inventory.view"],
      b2: ["reports.view"],
    });
    const weekly = await service.read(caller(RoleName.manager), null, undefined, NOW);
    expect(weekly).toMatchObject({
      weekStart: "2026-12-07",
      weekEnd: "2026-12-13",
      complete: true,
      earliestWeek: "2026-09-21",
    });
    const [kandy, matale] = weekly.branches;
    expect(kandy).toEqual({
      branchId: "b1",
      name: "Kandy",
      sales: 112000,
      salesCount: 41,
      previousSales: 100000,
      margin: { revenue: 1000, cost: 600, margin: 400, percent: 40 },
    });
    expect(matale).toEqual({
      branchId: "b2",
      name: "Matale",
      sales: 50000,
      salesCount: 20,
      previousSales: 0,
      margin: null,
    });
    expect(weekly.topSellers).toEqual([
      { productId: "p1", name: "Panadol 500mg", units: 40, revenue: 2400 },
      { productId: "p2", name: "Amoxicillin 250mg", units: 12, revenue: 1800.5 },
    ]);
    expect(weekly.slowMovers).toEqual([
      { productId: "p3", name: "Cetirizine 10mg", onHand: 120, value: 4000, lastSoldKey: "2026-11-02" },
      { productId: "p4", name: "Zinc syrup", onHand: 6, value: 900, lastSoldKey: null },
    ]);
    const marginCalls = prisma.$queryRaw.mock.calls.filter(
      (call) => sqlOf(call).includes("cost_price") && !sqlOf(call).includes("batch_stock"),
    );
    expect(marginCalls).toHaveLength(1);
    expect(marginCalls[0][2]).toBe("b1");
  });

  it("opens the week still running, and says it is not complete", async () => {
    const { service } = setup({ b1: ["reports.view"] });
    const weekly = await service.read(caller(RoleName.owner), null, "2026-12-14", NOW);
    expect(weekly.weekEnd).toBe("2026-12-20");
    expect(weekly.complete).toBe(false);
  });

  it("goes back 12 weeks and no further, and only from a Monday", async () => {
    const { service } = setup({ b1: ["reports.view"] });
    await expect(service.read(caller(RoleName.owner), null, "2026-09-21", NOW)).resolves.toMatchObject({
      weekStart: "2026-09-21",
    });
    for (const week of ["2026-09-14", "2026-12-21", "2026-12-15", "2026-02-30", "last week"]) {
      await expect(service.read(caller(RoleName.owner), null, week, NOW)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    }
  });

  it("gives no margin percentage without revenue", async () => {
    const { service } = setup({ b1: ["reports.view", "costs.view"] }, { revenue: 0, cost: 0 });
    const [kandy] = (await service.read(caller(RoleName.manager), "b1", undefined, NOW)).branches;
    expect(kandy.margin).toEqual({ revenue: 0, cost: 0, margin: 0, percent: null });
  });

  it("leaves out slow movers when no branch shown allows stock", async () => {
    const { service, prisma } = setup({ b1: ["reports.view"], b2: ["reports.view"] });
    const weekly = await service.read(caller(RoleName.manager), null, undefined, NOW);
    expect(weekly.slowMovers).toBeNull();
    expect(prisma.$queryRaw.mock.calls.some((call) => sqlOf(call).includes("batch_stock"))).toBe(false);
  });

  it("reads nothing when no branch allows reports", async () => {
    const { service, prisma } = setup({ b1: ["inventory.view"] });
    const weekly = await service.read(caller(RoleName.manager), null, undefined, NOW);
    expect(weekly).toMatchObject({ branches: [], topSellers: [], slowMovers: null });
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });
});
