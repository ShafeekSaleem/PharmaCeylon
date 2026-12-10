import { randomUUID } from "node:crypto";
import { DesktopPosRollout } from "@prisma/client";
import { DailyWorkService } from "../../src/dashboard/daily-work.service";
import { DashboardMetricsService } from "../../src/dashboard/dashboard-metrics.service";
import { StockReadService } from "../../src/inventory/stock/stock-read.service";
import { StockService } from "../../src/inventory/stock/stock.service";
import { AccessService } from "../../src/security/access.service";
import { PermissionsService } from "../../src/security/permissions.service";
import {
  businessToday,
  startOfBusinessDay,
  addDays,
} from "../../src/common/business-date.util";
import type { RequestUser } from "../../src/security/interfaces/authenticated-request.interface";
import { PERMISSION_KEYS } from "../../src/security/permission-catalog";
import { createPrisma, createStockedBatch, createTenant, type TenantFixture } from "./fixtures";

describe("Daily dashboard read models against PostgreSQL", () => {
  const prisma = createPrisma();
  let fx: TenantFixture;
  let user: RequestUser;
  const grants = new Set(PERMISSION_KEYS);
  const access = {
    resolve: async () => ({
      canSelfApprove: false,
      has: (key: string) => grants.has(key),
    }),
  };
  const queue = () => new DailyWorkService(prisma as never, access as never);

  beforeAll(async () => {
    fx = await createTenant(prisma, "daily-dashboard");
    user = {
      userId: fx.clerkId,
      tenantId: fx.tenantId,
      email: "daily@example.test",
      fullName: "Daily operator",
      authMethod: "cookie",
      branchRoles: [{ branchId: fx.mainBranchId, role: "cashier" }],
    };
  });
  afterAll(async () => prisma.$disconnect());

  it("counts every sale beyond the recent-list cap, in the branch business day and operator scope", async () => {
    const today = businessToday("Asia/Colombo").toISOString().slice(0, 10);
    const soldAt = new Date(
      startOfBusinessDay("Asia/Colombo", today).getTime() + 5 * 60_000,
    );
    await prisma.sale.createMany({
      data: Array.from({ length: 65 }, (_, n) => ({
        tenantId: fx.tenantId,
        branchId: fx.mainBranchId,
        invoiceNo: `DASH-${n}`,
        subtotal: 10,
        grandTotal: 10,
        soldBy: fx.clerkId,
        soldAt,
      })),
    });
    await prisma.sale.create({
      data: {
        tenantId: fx.tenantId,
        branchId: fx.mainBranchId,
        invoiceNo: "OTHER-SELLER",
        subtotal: 100,
        grandTotal: 100,
        soldBy: fx.managerId,
        soldAt,
      },
    });
    await prisma.sale.create({
      data: {
        tenantId: fx.tenantId,
        branchId: fx.otherBranchId,
        invoiceNo: "OTHER-BRANCH",
        subtotal: 1000,
        grandTotal: 1000,
        soldBy: fx.clerkId,
        soldAt,
      },
    });
    const service = new DashboardMetricsService(
      prisma as never,
      new StockReadService(prisma as never),
    );
    const result = await service.sales(user, fx.mainBranchId);
    expect(result.scope).toBe("personal");
    expect(result.today).toMatchObject({ count: 65, total: 650 });
    expect(result.hourly[0]).toMatchObject({ count: 65, total: 650 });
    expect(result.hourly).toHaveLength(24);
    const branch = await service.sales(
      {
        ...user,
        branchRoles: [{ branchId: fx.mainBranchId, role: "manager" }],
      },
      fx.mainBranchId,
    );
    expect(branch.today.count).toBe(66);
    expect(branch.today.total).toBe(750);
  });

  it("paginates complete counts, excludes other branches, and does not mark today's date overdue", async () => {
    await prisma.purchaseOrder.createMany({
      data: Array.from({ length: 14 }, (_, n) => ({
        tenantId: fx.tenantId,
        branchId: fx.mainBranchId,
        supplierId: fx.supplierId,
        poNumber: `WORK-${n}`,
        status: "pending_approval" as const,
        createdBy: fx.managerId,
        expectedOn: businessToday("Asia/Colombo"),
      })),
    });
    await prisma.purchaseOrder.create({
      data: {
        tenantId: fx.tenantId,
        branchId: fx.otherBranchId,
        supplierId: fx.supplierId,
        poNumber: "HIDDEN-BRANCH",
        status: "pending_approval",
        createdBy: fx.managerId,
      },
    });
    const page1 = await queue().get(user, fx.mainBranchId, {
      filter: "approvals",
      category: "purchasing",
      page: 1,
    });
    const page2 = await queue().get(user, fx.mainBranchId, {
      filter: "approvals",
      category: "purchasing",
      page: 2,
    });
    expect(page1.total).toBe(14);
    expect(page1.counts.overdue).toBe(0);
    expect(page1.items).toHaveLength(page1.pageSize);
    expect(
      new Set([...page1.items, ...page2.items].map((i) => i.id)).size,
    ).toBe(page1.items.length + page2.items.length);
  });

  it("explains self-approval blocks and removes completed workflows without a separate task update", async () => {
    const own = await prisma.purchaseOrder.create({
      data: {
        tenantId: fx.tenantId,
        branchId: fx.mainBranchId,
        supplierId: fx.supplierId,
        poNumber: "SELF-BLOCKED",
        status: "pending_approval",
        createdBy: fx.clerkId,
        expectedOn: addDays(businessToday("Asia/Colombo"), -1),
      },
    });
    const before = await queue().get(user, fx.mainBranchId, {
      filter: "overdue",
      category: "purchasing",
      page: 1,
    });
    expect(before.items.find((i) => i.id === `po:${own.id}`)).toMatchObject({
      blocked: true,
      action: "View request",
      overdue: true,
    });
    const decisions = await queue().get(user, fx.mainBranchId, {
      filter: "approvals",
      category: "purchasing",
      page: 1,
    });
    expect(decisions.total).toBe(14);
    await prisma.purchaseOrder.update({
      where: { id: own.id },
      data: { status: "received" },
    });
    const after = await queue().get(user, fx.mainBranchId, {
      filter: "overdue",
      category: "purchasing",
      page: 1,
    });
    expect(after.total).toBe(0);
  });

  it("shows approved stocktakes as posting work without a counter self-approval block", async () => {
    const count = await prisma.stocktake.create({ data: {
      tenantId: fx.tenantId, branchId: fx.mainBranchId, stocktakeNumber: randomUUID(),
      countedBy: fx.clerkId, status: "approved", approvedBy: fx.managerId, executionApprovalId: randomUUID(),
    } });
    const all = await queue().get(user, fx.mainBranchId, { filter: "all", category: "stocktakes", page: 1 });
    expect(all.items.find(item => item.id === `stocktake:${count.id}`)).toMatchObject({
      title: "Post approved stocktake", approval: false, blocked: false,
    });
    const approvals = await queue().get(user, fx.mainBranchId, { filter: "approvals", category: "stocktakes", page: 1 });
    expect(approvals.items.some(item => item.id === `stocktake:${count.id}`)).toBe(false);
    // Legacy approval has no fabricated evidence and still needs an actual reviewer.
    await prisma.stocktake.update({ where: { id: count.id, tenantId: fx.tenantId }, data: { executionApprovalId: null } });
    const legacy = await queue().get(user, fx.mainBranchId, { filter: "all", category: "stocktakes", page: 1 });
    expect(legacy.items.find(item => item.id === `stocktake:${count.id}`)).toMatchObject({
      title: "Review legacy stocktake approval", approval: true, blocked: true,
    });
  });

  it("gates sources by effective permissions, including custom roles", async () => {
    const restricted = new DailyWorkService(
      prisma as never,
      {
        resolve: async () => ({ canSelfApprove: false, has: () => false }),
      } as never,
    );
    expect(
      (await restricted.get(user, fx.mainBranchId, { filter: "all", page: 1 }))
        .total,
    ).toBe(0);
    const custom = {
      ...user,
      branchRoles: [{ branchId: fx.mainBranchId, role: "custom" as const }],
    };
    expect(
      (
        await queue().get(custom, fx.mainBranchId, {
          filter: "approvals",
          category: "purchasing",
          page: 1,
        })
      ).total,
    ).toBe(14);
  });

  it("supports a cashier-only source without relying on another workflow's SQL aliases", async () => {
    const held = await prisma.heldSale.create({
      data: {
        tenantId: fx.tenantId,
        branchId: fx.mainBranchId,
        holdRef: "DAILY-HOLD",
        heldBy: fx.clerkId,
        payload: { meta: { needsPharmacist: true } },
        itemCount: 1,
        total: 10,
      },
    });
    const cashier = new DailyWorkService(
      prisma as never,
      {
        resolve: async () => ({
          canSelfApprove: false,
          has: (key: string) => key === "sales.pos_use",
        }),
      } as never,
    );
    const work = await cashier.get(user, fx.mainBranchId, {
      filter: "all",
      page: 1,
    });
    expect(work.items).toEqual([
      expect.objectContaining({
        id: `hold:${held.id}`,
        status: "needs_review",
        mine: true,
      }),
    ]);
    await prisma.heldSale.delete({ where: { id: held.id } });
    expect(
      (await cashier.get(user, fx.mainBranchId, { filter: "all", page: 1 }))
        .total,
    ).toBe(0);
  });

  it("routes approved deliveries to receiving without an approval permission or self-approval block", async () => {
    const po = await prisma.purchaseOrder.create({ data: { tenantId: fx.tenantId, branchId: fx.mainBranchId,
      supplierId: fx.supplierId, poNumber: randomUUID(), status: "issued", createdBy: fx.clerkId } });
    const held = await prisma.heldDelivery.create({ data: { tenantId: fx.tenantId, branchId: fx.mainBranchId,
      purchaseOrderId: po.id, requestedBy: fx.clerkId, reasons: ["over_delivery"], payload: {} } });
    const receiving = new DailyWorkService(prisma as never, { resolve: async () => ({ canSelfApprove: false,
      has: (key: string) => ["purchasing.view", "purchasing.receive"].includes(key) }) } as never);
    expect((await receiving.get(user, fx.mainBranchId, { filter: "all", page: 1 })).items.some(item => item.id === `delivery:${held.id}`)).toBe(false);
    await prisma.heldDelivery.update({ where: { id: held.id, tenantId: fx.tenantId }, data: { status: "approved" } });
    const work = await receiving.get(user, fx.mainBranchId, { filter: "all", page: 1 });
    expect(work.items.find(item => item.id === `delivery:${held.id}`)).toMatchObject({ action: "Post receipt", approval: false, blocked: false });
  });

  it("maps batch.expiry_review to a counter quarantine step at a live branch", async () => {
    const stock = new StockService();
    await prisma.branch.update({
      where: { id: fx.mainBranchId, tenantId: fx.tenantId },
      data: { desktopPosRollout: DesktopPosRollout.live, desktopPosLiveAt: new Date() },
    });
    try {
      const batchId = await createStockedBatch(prisma, stock, fx, {
        qty: 5,
        expiryInDays: -2,
      });
      const permissions = new PermissionsService(prisma as never, { get: () => 0 } as never);
      const liveWork = new DailyWorkService(
        prisma as never,
        new AccessService(prisma as never, permissions),
      );
      const manager = {
        ...user,
        userId: fx.managerId,
        branchRoles: [{ branchId: fx.mainBranchId, role: "manager" as const }],
      };
      const work = await liveWork.get(manager, fx.mainBranchId, {
        filter: "counter",
        category: "inventory",
        page: 1,
        pageSize: 20,
      });
      const item = work.items.find((row) => row.id === `expiry:${batchId}`);
      expect(item).toMatchObject({ kind: "batch.expiry_review", where: "counter" });
      expect(item?.counterExecution).toMatchObject({
        operation: "POST /api/v1/inventory/batches/:id/quarantine",
        signedBody: { batchId, reasonCode: "expired" },
      });
    } finally {
      await prisma.branch.update({
        where: { id: fx.mainBranchId, tenantId: fx.tenantId },
        data: { desktopPosRollout: DesktopPosRollout.not_live, desktopPosLiveAt: null },
      });
    }
  });

  it("lists stocktake.approve for reviewers while a count is submitted", async () => {
    const st = await prisma.stocktake.create({
      data: {
        tenantId: fx.tenantId,
        branchId: fx.mainBranchId,
        stocktakeNumber: `ST-P6-${randomUUID().slice(0, 6)}`,
        countedBy: fx.clerkId,
        status: "submitted",
      },
    });
    const open = await queue().get(user, fx.mainBranchId, {
      kind: "stocktake.approve",
      filter: "all",
      page: 1,
    });
    expect(open.items.some((row) => row.id === `stocktake:${st.id}`)).toBe(true);
    await prisma.stocktake.update({
      where: { id: st.id, tenantId: fx.tenantId },
      data: { status: "cancelled" },
    });
    const after = await queue().get(user, fx.mainBranchId, {
      kind: "stocktake.approve",
      filter: "all",
      page: 1,
    });
    expect(after.items.some((row) => row.id === `stocktake:${st.id}`)).toBe(false);
  });

  it("lists counter_mismatch.review for transfer approvers while open", async () => {
    const approvalId = randomUUID();
    const transfer = await prisma.transfer.create({
      data: {
        tenantId: fx.tenantId,
        fromBranchId: fx.mainBranchId,
        toBranchId: fx.otherBranchId,
        transferNumber: `MM-${randomUUID().slice(0, 6)}`,
        status: "approved",
        requestedBy: fx.clerkId,
      },
    });
    await prisma.managementApproval.create({
      data: {
        id: approvalId,
        tenantId: fx.tenantId,
        branchId: fx.mainBranchId,
        documentType: "transfer",
        documentId: transfer.id,
        documentVersion: 1,
        documentDigest: "0".repeat(64),
        material: {},
        requestedByUserId: fx.clerkId,
        authorizedAction: "transfer.ship",
        approvedByUserId: fx.managerId,
        reason: "P6 dashboard work regression",
      },
    });
    await prisma.transfer.update({
      where: { id: transfer.id, tenantId: fx.tenantId },
      data: { executionApprovalId: approvalId },
    });
    const report = await prisma.counterMismatchReport.create({
      data: {
        tenantId: fx.tenantId,
        branchId: fx.mainBranchId,
        kind: "transfer_ship",
        documentId: transfer.id,
        reference: transfer.transferNumber,
        approvalId,
        documentVersion: 1,
        problem: "fewer_arrived",
        reportedBy: fx.clerkId,
      },
    });
    const open = await queue().get(user, fx.mainBranchId, {
      kind: "counter_mismatch.review",
      filter: "all",
      page: 1,
    });
    expect(open.items.some((row) => row.id === `mismatch:${report.id}`)).toBe(true);
    await prisma.counterMismatchReport.update({
      where: { id: report.id, tenantId: fx.tenantId },
      data: { status: "dismissed", dismissedBy: fx.managerId, dismissedAt: new Date() },
    });
    const after = await queue().get(user, fx.mainBranchId, {
      kind: "counter_mismatch.review",
      filter: "all",
      page: 1,
    });
    expect(after.items.some((row) => row.id === `mismatch:${report.id}`)).toBe(false);
  });

  it("keeps transfer.approve visible to branch approvers and drops it when approved", async () => {
    const permissions = new PermissionsService(prisma as never, { get: () => 0 } as never);
    const accessService = new AccessService(prisma as never, permissions);
    const service = new DailyWorkService(prisma as never, accessService);
    const manager = {
      ...user,
      userId: fx.managerId,
      branchRoles: [{ branchId: fx.mainBranchId, role: "manager" as const }],
    };
    const transfer = await prisma.transfer.create({
      data: {
        tenantId: fx.tenantId,
        fromBranchId: fx.mainBranchId,
        toBranchId: fx.otherBranchId,
        transferNumber: `P6-${randomUUID().slice(0, 8)}`,
        status: "requested",
        requestedBy: fx.clerkId,
      },
    });
    const open = await service.get(manager, fx.mainBranchId, {
      kind: "transfer.approve",
      filter: "all",
      page: 1,
    });
    expect(open.items.some((row) => row.id === `transfer:${transfer.id}`)).toBe(true);
    await prisma.transfer.update({
      where: { id: transfer.id, tenantId: fx.tenantId },
      data: { status: "approved" },
    });
    const after = await service.get(manager, fx.mainBranchId, {
      kind: "transfer.approve",
      filter: "all",
      page: 1,
    });
    expect(after.items.some((row) => row.id === `transfer:${transfer.id}`)).toBe(false);
  });

  it("counter-attention query omits approval and finance rows from full daily work", async () => {
    const stock = new StockService();
    const po = await prisma.purchaseOrder.create({
      data: {
        tenantId: fx.tenantId,
        branchId: fx.mainBranchId,
        supplierId: fx.supplierId,
        poNumber: randomUUID(),
        status: "pending_approval",
        createdBy: fx.clerkId,
      },
    });
    await prisma.branch.update({
      where: { id: fx.mainBranchId, tenantId: fx.tenantId },
      data: { desktopPosRollout: DesktopPosRollout.live, desktopPosLiveAt: new Date() },
    });
    try {
      await createStockedBatch(prisma, stock, fx, { qty: 4, expiryInDays: -1 });
      const permissions = new PermissionsService(prisma as never, { get: () => 0 } as never);
      const liveWork = new DailyWorkService(
        prisma as never,
        new AccessService(prisma as never, permissions),
      );
      const manager = {
        ...user,
        userId: fx.managerId,
        branchRoles: [{ branchId: fx.mainBranchId, role: "manager" as const }],
      };
      const full = await liveWork.get(manager, fx.mainBranchId, { filter: "all", page: 1, pageSize: 50 });
      expect(full.items.some((row) => row.id === `po:${po.id}`)).toBe(true);
      const counterFeed = await liveWork.get(
        manager,
        fx.mainBranchId,
        {
          filter: "counter",
          category: "inventory",
          kind: "batch.expiry_review",
          page: 1,
          pageSize: 50,
        },
        { kinds: ["batch.expiry_review"], pageSize: 50 },
      );
      expect(counterFeed.items.every((row) => row.kind === "batch.expiry_review")).toBe(true);
      expect(counterFeed.items.some((row) => row.id.startsWith("po:"))).toBe(false);
    } finally {
      await prisma.purchaseOrder.delete({ where: { id: po.id } });
      await prisma.branch.update({
        where: { id: fx.mainBranchId, tenantId: fx.tenantId },
        data: { desktopPosRollout: DesktopPosRollout.not_live, desktopPosLiveAt: null },
      });
    }
  });
});

describe("All branches dashboard against PostgreSQL", () => {
  const prisma = createPrisma();
  let fixture: TenantFixture;
  let user: RequestUser;

  beforeAll(async () => {
    fixture = await createTenant(prisma, "dashboard-branches");
    user = {
      userId: fixture.managerId, tenantId: fixture.tenantId, email: "manager@example.test",
      fullName: "Branch manager", authMethod: "cookie",
      branchRoles: [
        { branchId: fixture.mainBranchId, role: "manager" },
        { branchId: fixture.otherBranchId, role: "manager" },
      ],
    };
  });
  afterAll(() => prisma.$disconnect());

  it("returns 404 for an inactive branch and a branch in a different tenant", async () => {
    const inactive = await prisma.branch.create({
      data: {
        tenantId: user.tenantId, code: "INACTIVE", name: "Inactive branch",
        timezone: "Asia/Colombo", isActive: false,
      },
    });
    const service = new DashboardMetricsService(prisma as never, {} as never);
    await expect(service.performanceToday(user, inactive.id)).rejects.toMatchObject({ status: 404 });
    await expect(service.performanceToday({ ...user, tenantId: randomUUID() }, fixture.mainBranchId))
      .rejects.toMatchObject({ status: 404 });
  });

  it("subtracts completed customer returns from net sales without counting another transaction", async () => {
    const branchId = fixture.mainBranchId;
    const at = startOfBusinessDay("Asia/Colombo", businessToday("Asia/Colombo").toISOString().slice(0, 10));
    const sale = await prisma.sale.create({
      data: {
        tenantId: user.tenantId, branchId, invoiceNo: "PERFORMANCE-SALE", soldBy: user.userId,
        soldAt: at, subtotal: 500, grandTotal: 500, status: "partially_refunded",
      },
    });
    await prisma.goodsReturn.createMany({
      data: [
        {
          tenantId: user.tenantId, branchId, returnNumber: "PERFORMANCE-COMPLETED", saleId: sale.id,
          type: "customer", status: "completed", amount: 125, reason: "Completed refund",
          requestedBy: user.userId, createdAt: at,
        },
        {
          tenantId: user.tenantId, branchId, returnNumber: "PERFORMANCE-DRAFT", saleId: sale.id,
          type: "customer", status: "draft", amount: 50, reason: "Pending refund",
          requestedBy: user.userId, createdAt: at,
        },
      ],
    });

    const service = new DashboardMetricsService(prisma as never, {} as never);
    await expect(service.performanceToday(user, branchId)).resolves.toMatchObject({
      sales: 375, completed: 1, previousSales: 0, previousCompleted: 0,
    });
  });

  it("filters due snapshots before the cap, keeps exact counts, and flags missing due rows", async () => {
    const today = businessToday("Asia/Colombo");
    const { mainBranchId, otherBranchId, supplierId, clerkId } = fixture;
    await prisma.purchaseOrder.createMany({
      data: ([
        [mainBranchId, "Due A", today],
        [mainBranchId, "Future A", addDays(today, 1)],
        [otherBranchId, "Due B", today],
        [otherBranchId, "Late B", addDays(today, -1)],
        [otherBranchId, "Future B", addDays(today, 1)],
      ] as const).map(([branchId, poNumber, expectedOn]) => ({
        tenantId: user.tenantId, branchId, poNumber,
        supplierId, expectedOn, status: "pending_approval", createdBy: clerkId,
      })),
    });
    const service = new DailyWorkService(prisma as never, {
      resolve: async () => ({
        canSelfApprove: false,
        has: (key: string) => ["purchasing.view", "purchasing.approve"].includes(key),
      }),
    } as never);
    const query = { filter: "all", category: "purchasing", deadline: "due", page: 1, pageSize: 4 } as const;

    const complete = await service.getBranchesScope(user, mainBranchId, query, { snapshotCap: 2 });
    expect(complete).toMatchObject({ dueToday: 2, total: 3, truncated: false });
    expect(complete.counts).toMatchObject({ all: 5, overdue: 1 });
    expect(complete.items[0]?.reference).toBe("Late B");
    expect(complete.items.map((item) => item.reference).sort()).toEqual(["Due A", "Due B", "Late B"]);

    const capped = await service.getBranchesScope(user, mainBranchId, query, { snapshotCap: 1 });
    expect(capped).toMatchObject({ dueToday: 2, total: 2, truncated: true });
    expect(capped.counts).toMatchObject({ all: 5, overdue: 1 });
    expect(capped.branches?.find((branch) => branch.branchId === otherBranchId)?.truncated).toBe(true);
    expect(capped.branches?.find((branch) => branch.branchId === mainBranchId)?.truncated).toBe(false);
  });
});
