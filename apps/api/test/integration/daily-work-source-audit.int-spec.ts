import { randomUUID } from "node:crypto";
import { DesktopPosRollout } from "@prisma/client";
import type { WorkFilter } from "@pharmaceylon/shared";
import { addDays, businessToday } from "../../src/common/business-date.util";
import { DailyWorkService } from "../../src/dashboard/daily-work.service";
import { matchesWorkFilter } from "../../src/dashboard/daily-work-filter";
import { StockService } from "../../src/inventory/stock/stock.service";
import type { RequestUser } from "../../src/security/interfaces/authenticated-request.interface";
import { PERMISSION_KEYS } from "../../src/security/permission-catalog";
import { createPrisma, createStockedBatch, createTenant, type TenantFixture } from "./fixtures";

/**
 * W11 #145 source audit, second pass (docs/W11_SOURCE_AUDIT.md): what the first, static pass left
 * open. Each source's status transitions against a real database, and agreement between the page,
 * `total`, `counts` and `categories` for every filter (the web nav badges read `categories`).
 */
describe("Daily work source audit", () => {
  const prisma = createPrisma();
  afterAll(async () => prisma.$disconnect());

  const grants = new Set<string>(PERMISSION_KEYS);
  const access = { resolve: async () => ({ canSelfApprove: false, roleKeys: ["manager"], has: (k: string) => grants.has(k) }) };
  const work = new DailyWorkService(prisma as never, access as never);
  const FILTERS: WorkFilter[] = ["all", "mine", "team", "approvals", "overdue", "counter", "blocked"];

  const asClerk = (fx: TenantFixture): RequestUser => ({
    userId: fx.clerkId,
    tenantId: fx.tenantId,
    email: "audit@it.test",
    fullName: "Audit clerk",
    authMethod: "cookie",
    branchRoles: [
      { branchId: fx.mainBranchId, role: "manager" },
      { branchId: fx.otherBranchId, role: "manager" },
    ],
  });

  async function kindOf(fx: TenantFixture, id: string, branchId = fx.mainBranchId) {
    const res = await work.get(asClerk(fx), branchId, { filter: "all", page: 1 }, { snapshot: true });
    return res.items.find((i) => i.id === id)?.kind ?? null;
  }

  const ref = () => randomUUID().slice(0, 8);

  describe("status transitions", () => {
    let fx: TenantFixture;
    beforeAll(async () => {
      fx = await createTenant(prisma, "dw-audit-transitions");
    });

    it("purchase order: draft → approve → receive → gone", async () => {
      const po = await prisma.purchaseOrder.create({
        data: {
          tenantId: fx.tenantId, branchId: fx.mainBranchId, supplierId: fx.supplierId,
          poNumber: `AU-${ref()}`, status: "draft", createdBy: fx.clerkId,
        },
      });
      const id = `po:${po.id}`;
      const step = async (status: "pending_approval" | "issued" | "partially_received" | "received" | "cancelled") =>
        prisma.purchaseOrder.update({ where: { id: po.id }, data: { status } });

      expect(await kindOf(fx, id)).toBe("purchase_order.draft");
      await step("pending_approval");
      expect(await kindOf(fx, id)).toBe("purchase_order.approve");
      await step("issued");
      expect(await kindOf(fx, id)).toBe("purchase_order.receive");
      await step("partially_received");
      expect(await kindOf(fx, id)).toBe("purchase_order.receive");
      await step("received");
      expect(await kindOf(fx, id)).toBeNull();
    });

    it("purchase order: a cancelled order leaves Daily work", async () => {
      const po = await prisma.purchaseOrder.create({
        data: {
          tenantId: fx.tenantId, branchId: fx.mainBranchId, supplierId: fx.supplierId,
          poNumber: `AU-${ref()}`, status: "pending_approval", createdBy: fx.managerId,
        },
      });
      expect(await kindOf(fx, `po:${po.id}`)).toBe("purchase_order.approve");
      await prisma.purchaseOrder.update({ where: { id: po.id }, data: { status: "cancelled" } });
      expect(await kindOf(fx, `po:${po.id}`)).toBeNull();
    });

    it("transfer: approve and ship at the sending branch, receive only at the receiving branch", async () => {
      const t = await prisma.transfer.create({
        data: {
          tenantId: fx.tenantId, fromBranchId: fx.mainBranchId, toBranchId: fx.otherBranchId,
          transferNumber: `AU-${ref()}`, status: "requested", requestedBy: fx.managerId,
        },
      });
      const id = `transfer:${t.id}`;
      const step = (status: "approved" | "in_transit" | "partially_received" | "received" | "rejected") =>
        prisma.transfer.update({ where: { id: t.id }, data: { status } });

      expect(await kindOf(fx, id)).toBe("transfer.approve");
      expect(await kindOf(fx, id, fx.otherBranchId)).toBeNull();
      await step("approved");
      expect(await kindOf(fx, id)).toBe("transfer.ship");
      expect(await kindOf(fx, id, fx.otherBranchId)).toBeNull();
      await step("in_transit");
      expect(await kindOf(fx, id)).toBeNull();
      expect(await kindOf(fx, id, fx.otherBranchId)).toBe("transfer.receive");
      await step("partially_received");
      expect(await kindOf(fx, id, fx.otherBranchId)).toBe("transfer.receive");
      await step("received");
      expect(await kindOf(fx, id, fx.otherBranchId)).toBeNull();
    });

    it("transfer: a rejected request leaves both branches", async () => {
      const t = await prisma.transfer.create({
        data: {
          tenantId: fx.tenantId, fromBranchId: fx.mainBranchId, toBranchId: fx.otherBranchId,
          transferNumber: `AU-${ref()}`, status: "requested", requestedBy: fx.managerId,
        },
      });
      await prisma.transfer.update({ where: { id: t.id }, data: { status: "rejected" } });
      expect(await kindOf(fx, `transfer:${t.id}`)).toBeNull();
      expect(await kindOf(fx, `transfer:${t.id}`, fx.otherBranchId)).toBeNull();
    });

    it("held write-off: approve → post → gone once accepted or rejected", async () => {
      const batchId = await createStockedBatch(prisma, new StockService(), fx, { qty: 10 });
      const held = () =>
        prisma.heldAdjustment.create({
          data: {
            tenantId: fx.tenantId, branchId: fx.mainBranchId, productId: fx.productId, batchId,
            kind: "damaged", qty: 2, value: "20.00", payload: {}, requestedBy: fx.managerId,
          },
        });
      const a = await held();
      expect(await kindOf(fx, `adjustment:${a.id}`)).toBe("held_adjustment.approve");
      await prisma.heldAdjustment.update({ where: { id: a.id }, data: { status: "approved" } });
      expect(await kindOf(fx, `adjustment:${a.id}`)).toBe("held_adjustment.post");
      await prisma.heldAdjustment.update({ where: { id: a.id }, data: { status: "accepted" } });
      expect(await kindOf(fx, `adjustment:${a.id}`)).toBeNull();

      const b = await held();
      await prisma.heldAdjustment.update({ where: { id: b.id }, data: { status: "rejected" } });
      expect(await kindOf(fx, `adjustment:${b.id}`)).toBeNull();
    });

    it("supplier return: draft → approve → complete → gone", async () => {
      const r = await prisma.goodsReturn.create({
        data: {
          tenantId: fx.tenantId, branchId: fx.mainBranchId, returnNumber: `AU-${ref()}`, type: "supplier",
          status: "draft", supplierId: fx.supplierId, reason: "Short dated", amount: "20.00", requestedBy: fx.clerkId,
        },
      });
      const id = `return:${r.id}`;
      const step = (status: "pending_approval" | "awaiting_logistics" | "in_review" | "completed") =>
        prisma.goodsReturn.update({ where: { id: r.id }, data: { status } });

      expect(await kindOf(fx, id)).toBe("goods_return.draft");
      await step("pending_approval");
      expect(await kindOf(fx, id)).toBe("goods_return.approve");
      await step("awaiting_logistics");
      expect(await kindOf(fx, id)).toBe("goods_return.complete");
      await step("in_review");
      expect(await kindOf(fx, id)).toBe("goods_return.complete");
      await step("completed");
      expect(await kindOf(fx, id)).toBeNull();
    });

    it("stocktake: prepare → count → approve → post → complete → gone", async () => {
      const s = await prisma.stocktake.create({
        data: {
          tenantId: fx.tenantId, branchId: fx.mainBranchId, stocktakeNumber: `AU-${ref()}`,
          countedBy: fx.managerId, status: "draft",
        },
      });
      const id = `stocktake:${s.id}`;
      expect(await kindOf(fx, id)).toBe("stocktake.prepare");
      await prisma.stocktake.update({ where: { id: s.id }, data: { status: "counting" } });
      expect(await kindOf(fx, id)).toBe("stocktake.count");
      await prisma.stocktake.update({ where: { id: s.id }, data: { status: "submitted" } });
      expect(await kindOf(fx, id)).toBe("stocktake.approve");
      await prisma.stocktake.update({
        where: { id: s.id },
        data: { status: "approved", approvedBy: fx.ownerId, executionApprovalId: randomUUID() },
      });
      expect(await kindOf(fx, id)).toBe("stocktake.post");
      await prisma.stocktake.update({ where: { id: s.id }, data: { status: "posted" } });
      expect(await kindOf(fx, id)).toBe("stocktake.complete");
      await prisma.stocktake.update({ where: { id: s.id }, data: { status: "completed" } });
      expect(await kindOf(fx, id)).toBeNull();
    });
  });

  describe("page, total, counts and categories agree", () => {
    let fx: TenantFixture;
    beforeAll(async () => {
      fx = await createTenant(prisma, "dw-audit-counts");
      // Live branch, so counter steps sit under "At the counter".
      await prisma.branch.update({
        where: { id: fx.mainBranchId, tenantId: fx.tenantId },
        data: { desktopPosRollout: DesktopPosRollout.live, desktopPosLiveAt: new Date() },
      });
      const yesterday = addDays(businessToday("Asia/Colombo"), -1);
      const po = (status: "draft" | "pending_approval" | "issued", createdBy: string, expectedOn?: Date) =>
        prisma.purchaseOrder.create({
          data: {
            tenantId: fx.tenantId, branchId: fx.mainBranchId, supplierId: fx.supplierId,
            poNumber: `AC-${ref()}`, status, createdBy, expectedOn,
          },
        });
      await po("draft", fx.clerkId); // mine
      await po("pending_approval", fx.clerkId); // blocked: the viewer asked for it
      await po("pending_approval", fx.managerId); // a decision
      await po("pending_approval", fx.managerId, yesterday); // an overdue decision
      await po("issued", fx.managerId, yesterday); // overdue receiving, team work
      await prisma.transfer.create({
        data: {
          tenantId: fx.tenantId, fromBranchId: fx.mainBranchId, toBranchId: fx.otherBranchId,
          transferNumber: `AC-${ref()}`, status: "approved", requestedBy: fx.managerId,
        },
      }); // at the counter
      await prisma.goodsReturn.create({
        data: {
          tenantId: fx.tenantId, branchId: fx.mainBranchId, returnNumber: `AC-${ref()}`, type: "supplier",
          status: "pending_approval", supplierId: fx.supplierId, reason: "Damaged", amount: "5.00", requestedBy: fx.managerId,
        },
      });
      await prisma.stocktake.create({
        data: {
          tenantId: fx.tenantId, branchId: fx.mainBranchId, stocktakeNumber: `AC-${ref()}`,
          countedBy: fx.clerkId, status: "submitted",
        },
      }); // blocked: the viewer counted it
    });

    it.each(FILTERS)("filter %s: the page holds exactly `total` = `counts[filter]` matching rows", async (filter) => {
      const res = await work.get(asClerk(fx), fx.mainBranchId, { filter, page: 1 }, { snapshot: true });
      expect(res.items).toHaveLength(res.total);
      expect(res.total).toBe(res.counts[filter]);
      for (const item of res.items) expect(matchesWorkFilter(item, filter)).toBe(true);
    });

    it("has rows in every filter, so the agreement above is not vacuous", async () => {
      const res = await work.get(asClerk(fx), fx.mainBranchId, { filter: "all", page: 1 }, { snapshot: true });
      for (const filter of FILTERS) expect([filter, res.counts[filter] > 0]).toEqual([filter, true]);
    });

    it("categories (the nav badges) add up to All work and match the rows in each area", async () => {
      const res = await work.get(asClerk(fx), fx.mainBranchId, { filter: "all", page: 1 }, { snapshot: true });
      const byCategory: Record<string, number> = {};
      for (const item of res.items) byCategory[item.category] = (byCategory[item.category] ?? 0) + 1;
      expect(res.categories).toEqual(byCategory);
      expect(Object.values(res.categories).reduce((a, b) => a + (b ?? 0), 0)).toBe(res.counts.all);
    });

    it("a category filter narrows counts to that area and keeps categories for every area", async () => {
      const all = await work.get(asClerk(fx), fx.mainBranchId, { filter: "all", page: 1 }, { snapshot: true });
      const res = await work.get(
        asClerk(fx), fx.mainBranchId, { filter: "all", category: "purchasing", page: 1 }, { snapshot: true },
      );
      expect(res.counts.all).toBe(all.categories.purchasing);
      expect(res.items.every((i) => i.category === "purchasing")).toBe(true);
      expect(res.categories).toEqual(all.categories);
    });

    it("paging the default page size covers every row once", async () => {
      const seen: string[] = [];
      const first = await work.get(asClerk(fx), fx.mainBranchId, { filter: "all", page: 1 });
      const pages = Math.ceil(first.total / first.pageSize);
      for (let page = 1; page <= pages; page += 1) {
        const res = await work.get(asClerk(fx), fx.mainBranchId, { filter: "all", page });
        seen.push(...res.items.map((i) => i.id));
      }
      expect(seen).toHaveLength(first.total);
      expect(new Set(seen).size).toBe(first.total);
    });
  });
});
