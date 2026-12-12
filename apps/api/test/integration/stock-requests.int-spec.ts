import { randomUUID } from "node:crypto";
import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { AuditService } from "../../src/audit/audit.service";
import { StockService } from "../../src/inventory/stock/stock.service";
import { AccessService } from "../../src/security/access.service";
import type { RequestUser } from "../../src/security/interfaces/authenticated-request.interface";
import { ManagementApprovalsService } from "../../src/security/management-approvals.service";
import { StockRequestsService } from "../../src/transfers/stock-requests/stock-requests.service";
import { TransfersService } from "../../src/transfers/transfers.service";
import { actor, createPrisma, createStockedBatch, createTenant, daysFromToday, type TenantFixture } from "./fixtures";

/**
 * UI1 #205 Phase 4 ("Request transfer"): Kandy (the other branch) asks Main for stock; Main sends
 * it as a normal transfer or declines; Kandy may cancel while it is open.
 */
describe("Stock requests between branches", () => {
  const prisma: PrismaClient = createPrisma();
  afterAll(async () => prisma.$disconnect());

  const audit = new AuditService(prisma as never);
  const stock = new StockService();
  const access = new AccessService(prisma as never, {} as never);
  const approvals = new ManagementApprovalsService(access, audit);
  const transfers = new TransfersService(prisma as never, audit, stock, access, approvals);
  const notified: Array<{ kind: string; args: unknown[] }> = [];
  const notifications = {
    notifyByPermission: async (...args: unknown[]) => {
      notified.push({ kind: "permission", args });
      return 1;
    },
    notifyUser: async (...args: unknown[]) => {
      notified.push({ kind: "user", args });
    },
    resolveRequestNotices: async () => undefined,
  };
  const requests = new StockRequestsService(prisma as never, audit, notifications as never);

  let fx: TenantFixture;
  const asking = () => fx.otherBranchId;
  const asked = () => fx.mainBranchId;
  const user = (userId: string): RequestUser => ({
    userId, tenantId: fx.tenantId, tokenVersion: 0, branchRoles: [], email: "sr@it.test",
    fullName: "Stock request actor", authMethod: "cookie",
  });

  beforeAll(async () => {
    fx = await createTenant(prisma, "stock-requests");
  });
  beforeEach(async () => {
    notified.length = 0;
    await prisma.stockRequest.updateMany({ where: { tenantId: fx.tenantId, status: "open" }, data: { status: "cancelled" } });
  });

  const ask = (qty = 20, extra: Record<string, unknown> = {}) =>
    requests.create(user(fx.clerkId), asking(), { fromBranchId: asked(), productId: fx.productId, qty, ...extra });

  it("records the request, tells the branch asked, and refuses asking twice", async () => {
    const made = await ask(20, { note: "Out since Monday", neededBy: daysFromToday(3).toISOString().slice(0, 10) });
    expect(made).toMatchObject({ status: "open", qty: 20, note: "Out since Monday", transfer: null });
    expect(made.fromBranch.id).toBe(asked());
    expect(made.toBranch.id).toBe(asking());

    expect(notified).toHaveLength(1);
    expect(notified[0].args[1]).toBe("transfers.manage");
    expect(notified[0].args[5]).toEqual({ branchId: asked() });

    await expect(ask(5)).rejects.toBeInstanceOf(ConflictException);

    const mine = await requests.list(fx.tenantId, asking(), { direction: "in" });
    expect(mine.map((r) => r.id)).toContain(made.id);
    const ofMe = await requests.list(fx.tenantId, asked(), { direction: "out" });
    expect(ofMe.map((r) => r.id)).toContain(made.id);
    // The branch asked sees nothing under "in", and the asker nothing under "out".
    expect((await requests.list(fx.tenantId, asked(), { direction: "in" })).map((r) => r.id)).not.toContain(made.id);

    const events = await prisma.auditEvent.count({ where: { tenantId: fx.tenantId, entityId: made.id, eventName: "stock_request.created" } });
    expect(events).toBe(1);
  });

  it("refuses asking your own branch, a past date, or an inactive product", async () => {
    await expect(
      requests.create(user(fx.clerkId), asking(), { fromBranchId: asking(), productId: fx.productId, qty: 1 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(ask(1, { neededBy: daysFromToday(-2).toISOString().slice(0, 10) })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    const inactive = await prisma.product.create({
      data: { tenantId: fx.tenantId, sku: `SR-${randomUUID().slice(0, 6)}`, name: "Retired line", isActive: false },
    });
    await expect(
      requests.create(user(fx.clerkId), asking(), { fromBranchId: asked(), productId: inactive.id, qty: 1 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("is answered by the transfer the branch asked sends, which then follows its normal approval", async () => {
    const made = await ask(6);
    const batchId = await createStockedBatch(prisma, stock, fx, { qty: 10 });
    const transfer = await transfers.create(user(fx.clerkId), asked(), actor(fx.clerkId, ["transfers.manage"]), {
      toBranchId: asking(),
      items: [{ productId: fx.productId, batchId, qty: 6 }],
      stockRequestId: made.id,
    });
    expect(transfer!.status).toBe("requested");

    const [answered] = (await requests.list(fx.tenantId, asking(), { direction: "in", scope: "recent" })).filter(
      (r) => r.id === made.id,
    );
    expect(answered.status).toBe("sent");
    expect(answered.transfer).toMatchObject({ id: transfer!.id });
    // The transfer knows who asked for it.
    const listed = await transfers.getOne(fx.tenantId, asked(), transfer!.id);
    expect((listed as { stockRequest?: { id: string } }).stockRequest?.id).toBe(made.id);

    // Sending again on the same request is refused, and that second transfer is never created.
    const before = await prisma.transfer.count({ where: { tenantId: fx.tenantId } });
    await expect(
      transfers.create(user(fx.clerkId), asked(), actor(fx.clerkId, ["transfers.manage"]), {
        toBranchId: asking(),
        items: [{ productId: fx.productId, batchId, qty: 1 }],
        stockRequestId: made.id,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(await prisma.transfer.count({ where: { tenantId: fx.tenantId } })).toBe(before);
  });

  it("refuses a transfer that doesn't carry the product asked for, or goes to another branch", async () => {
    const made = await ask(2);
    const other = await prisma.product.create({
      data: { tenantId: fx.tenantId, sku: `SR-${randomUUID().slice(0, 6)}`, name: "Something else", rangeStatus: "RANGED" },
    });
    const batch = await prisma.batch.create({
      data: {
        tenantId: fx.tenantId, branchId: asked(), productId: other.id, batchNo: `X-${randomUUID().slice(0, 4)}`,
        expiryDate: daysFromToday(200), costPrice: "1.00", sellingPrice: "2.00", supplierId: fx.supplierId,
      },
    });
    await prisma.$transaction((tx) =>
      stock.receive(
        tx,
        { tenantId: fx.tenantId, branchId: asked(), userId: fx.ownerId, referenceType: "adjustment", referenceId: randomUUID() },
        [{ productId: other.id, batchId: batch.id, qty: 5, movementType: "opening_stock" }],
      ),
    );
    await expect(
      transfers.create(user(fx.clerkId), asked(), actor(fx.clerkId, ["transfers.manage"]), {
        toBranchId: asking(),
        items: [{ productId: other.id, batchId: batch.id, qty: 1 }],
        stockRequestId: made.id,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    // Answering from the wrong side: the asking branch can't "send" its own request.
    const ownBatch = await createStockedBatch(prisma, stock, fx, { qty: 3, branchId: asking() });
    await expect(
      transfers.create(user(fx.clerkId), asking(), actor(fx.clerkId, ["transfers.manage"]), {
        toBranchId: asked(),
        items: [{ productId: fx.productId, batchId: ownBatch, qty: 1 }],
        stockRequestId: made.id,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect((await requests.list(fx.tenantId, asking(), { direction: "in" })).find((r) => r.id === made.id)?.status).toBe("open");
  });

  it("can be declined by the branch asked with a reason the asker is told, and cancelled only while open", async () => {
    const made = await ask(4);
    await expect(requests.decline(user(fx.managerId), asking(), made.id, { reason: "x" })).rejects.toBeInstanceOf(
      NotFoundException,
    );
    const declined = await requests.decline(user(fx.managerId), asked(), made.id, { reason: "We are low too" });
    expect(declined).toMatchObject({ status: "declined", declineReason: "We are low too" });
    expect(notified.find((n) => n.kind === "user")?.args[1]).toBe(fx.clerkId);
    await expect(requests.cancel(user(fx.clerkId), asking(), made.id)).rejects.toBeInstanceOf(ConflictException);

    const again = await ask(4);
    await expect(requests.cancel(user(fx.clerkId), asked(), again.id)).rejects.toBeInstanceOf(NotFoundException);
    expect(await requests.cancel(user(fx.clerkId), asking(), again.id)).toMatchObject({ status: "cancelled" });
  });
});
