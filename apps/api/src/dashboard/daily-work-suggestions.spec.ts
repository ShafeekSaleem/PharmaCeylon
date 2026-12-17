import { DesktopPosRollout, Prisma } from "@prisma/client";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { DailyWorkService } from "./daily-work.service";
import { expiryPlanListSql } from "./daily-work-suggestions";

const tenantId = "00000000-0000-4000-8000-000000000001";
const branchId = "00000000-0000-4000-8000-000000000002";
const user = { userId: "00000000-0000-4000-8000-000000000003", tenantId } as RequestUser;
const HOUR = 3_600_000;

function setup(permissions: string[], rows: unknown[] = []) {
  const now = Date.now();
  const prisma = {
    branch: {
      findFirst: jest.fn().mockResolvedValue({
        createdAt: new Date(now - 30 * 24 * HOUR),
        setupRequired: false,
        name: "Colombo 03",
        timezone: "Asia/Colombo",
        desktopPosRollout: DesktopPosRollout.not_live,
        desktopPosLiveAt: null,
        posFallbackStartedAt: null,
        posFallbackEndsAt: null,
      }),
    },
    userBranchRole: { findMany: jest.fn().mockResolvedValue([]) },
    appUser: { findMany: jest.fn().mockResolvedValue([]) },
    $queryRaw: jest.fn().mockResolvedValue(
      rows.length
        ? rows
        : [
            {
              items: [],
              total: 0,
              counts: { all: 0, mine: 0, team: 0, approvals: 0, overdue: 0, counter: 0, blocked: 0 },
              categories: {},
            },
          ],
    ),
  };
  const access = {
    resolve: jest.fn().mockResolvedValue({
      has: (key: string) => permissions.includes(key),
      canSelfApprove: false,
      roleKeys: ["owner"],
    }),
  };
  const service = new DailyWorkService(prisma as never, access as never, { get: jest.fn() } as never);
  const sql = () => (prisma.$queryRaw.mock.calls[0][0] as Prisma.Sql).sql;
  return { prisma, service, sql };
}

describe("Daily work suggestions (phone Work phase 3b)", () => {
  it("adds the reorder suggestion only for people who can order", async () => {
    const viewOnly = setup(["purchasing.view"]);
    await viewOnly.service.get(user, branchId, { filter: "all", page: 1 });
    expect(viewOnly.sql()).not.toContain("'reorder.suggest'");

    const buyer = setup(["purchasing.view", "purchasing.manage"]);
    await buyer.service.get(user, branchId, { filter: "all", page: 1 });
    expect(buyer.sql()).toContain("'reorder.suggest'");
    // Nothing is suggested for a product that already has an order on the way.
    expect(buyer.sql()).toContain("purchase_order_item");
  });

  it("adds stock requests from other branches for people who can send stock", async () => {
    const viewer = setup(["transfers.view"]);
    await viewer.service.get(user, branchId, { filter: "all", page: 1 });
    expect(viewer.sql()).not.toContain("'stock_request.respond'");

    const sender = setup(["transfers.view", "transfers.manage"]);
    await sender.service.get(user, branchId, { filter: "all", page: 1 });
    expect(sender.sql()).toContain("'stock_request.respond'");
    expect(sender.sql()).toContain("FROM stock_request");
  });

  it("adds one expiry plan row for people who can see stock", async () => {
    const none = setup(["purchasing.view"]);
    await none.service.get(user, branchId, { filter: "all", page: 1 });
    expect(none.sql()).not.toContain("'batch.expiry_plan'");

    const stock = setup(["inventory.view"]);
    await stock.service.get(user, branchId, { filter: "all", page: 1 });
    expect(stock.sql()).toContain("'batch.expiry_plan'");
  });

  it("never adds a suggestion when the person has no permissions", async () => {
    const { prisma, service } = setup([]);
    await service.get(user, branchId, { filter: "all", page: 1 });
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it("lists expiring batches and hides their value without costs.view", async () => {
    const row = {
      batch_id: "b1",
      product_id: "p1",
      product_name: "Panadol 500mg",
      batch_no: "LOT-7",
      expiry_date: new Date("2027-02-20T00:00:00Z"),
      cost_price: new Prisma.Decimal("12.5"),
      supplier_id: "s1",
      supplier_name: "Hemas",
      available: 40,
      excess: 30,
      sold_90: 9,
      busier_id: "br2",
      busier_name: "Kandy",
      busier_sold: 60,
    };
    const noCosts = setup(["inventory.view"], [row]);
    const plan = await noCosts.service.expiryPlan(user, branchId);
    expect(plan.timezone).toBe("Asia/Colombo");
    expect(plan.batches).toEqual([
      {
        batchId: "b1",
        productId: "p1",
        productName: "Panadol 500mg",
        batchNo: "LOT-7",
        expiryDate: "2027-02-20",
        available: 40,
        excess: 30,
        soldLast90Days: 9,
        value: null,
        supplier: { id: "s1", name: "Hemas" },
        busierBranch: { id: "br2", name: "Kandy", soldLast90Days: 60 },
      },
    ]);

    const withCosts = setup(["inventory.view", "costs.view"], [row]);
    const costed = await withCosts.service.expiryPlan(user, branchId);
    expect(costed.batches[0].value).toBe(375);
  });

  it("keeps the expiry plan to batches outside the 30-day review window", () => {
    const sql = expiryPlanListSql(tenantId, branchId, new Date("2026-12-17T00:00:00Z"), new Date()).sql;
    expect(sql).toContain("expiry_date");
    expect(sql).not.toContain("kind IN");
  });
});
