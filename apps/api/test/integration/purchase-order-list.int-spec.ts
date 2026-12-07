import { randomUUID } from "node:crypto";
import { AuditService } from "../../src/audit/audit.service";
import { PurchasingService } from "../../src/purchasing/purchasing.service";
import { createPrisma, createTenant, type TenantFixture } from "./fixtures";

/**
 * UI1 #205 Phase 4 (Purchasing): the order list says when an order was issued and whether a
 * delivery for it is at the branch but not booked in ("Delivered, not booked in" / "At the counter").
 */
describe("Purchase order list: issue date and waiting deliveries", () => {
  const prisma = createPrisma();
  afterAll(async () => prisma.$disconnect());
  const purchasing = new PurchasingService(prisma as never, new AuditService(prisma as never), {} as never, {} as never);

  let fx: TenantFixture;
  beforeAll(async () => {
    fx = await createTenant(prisma, "po-list");
  });

  const order = (status: "draft" | "issued" | "cancelled" = "issued") =>
    prisma.purchaseOrder.create({
      data: {
        tenantId: fx.tenantId, branchId: fx.mainBranchId, supplierId: fx.supplierId,
        poNumber: `PL-${randomUUID().slice(0, 8)}`, status, createdBy: fx.clerkId,
      },
    });
  const row = async (id: string) =>
    ((await purchasing.listPurchaseOrders(fx.tenantId, fx.mainBranchId)) as Array<Record<string, unknown>>).find(
      (r) => r.id === id,
    )!;

  it("stamps the issue date without voiding approvals pinned to the order", async () => {
    const po = await order("draft");
    await purchasing.issuePurchaseOrder(fx.tenantId, fx.mainBranchId, fx.clerkId, po.id);
    const after = await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: po.id } });
    expect(after.status).toBe("issued");
    expect(after.issuedAt).toBeInstanceOf(Date);
    // When it was issued is progress, not approved material.
    expect(after.approvalVersion).toBe(po.approvalVersion);
    expect((await row(po.id)).issuedAt).toEqual(after.issuedAt);
  });

  it("reports a prepared delivery as needing approval, then at the counter once approved", async () => {
    const po = await order();
    expect((await row(po.id)).waitingDelivery).toBeNull();

    const prepared = await prisma.preparedReceipt.create({
      data: {
        tenantId: fx.tenantId, branchId: fx.mainBranchId, purchaseOrderId: po.id,
        payload: {}, preparedBy: fx.managerId,
      },
    });
    expect((await row(po.id)).waitingDelivery).toMatchObject({
      source: "prepared_receipt", id: prepared.id, state: "needs_approval",
    });

    await prisma.preparedReceipt.update({ where: { id: prepared.id }, data: { status: "approved" } });
    expect((await row(po.id)).waitingDelivery).toMatchObject({ id: prepared.id, state: "at_counter" });

    await prisma.preparedReceipt.update({ where: { id: prepared.id }, data: { status: "cancelled" } });
    expect((await row(po.id)).waitingDelivery).toBeNull();
  });

  it("reports a delivery held at the counter, and never one on a cancelled order", async () => {
    const po = await order();
    const held = await prisma.heldDelivery.create({
      data: {
        tenantId: fx.tenantId, branchId: fx.mainBranchId, purchaseOrderId: po.id,
        reasons: ["over_delivery"], payload: {}, requestedBy: fx.clerkId,
      },
    });
    expect((await row(po.id)).waitingDelivery).toMatchObject({
      source: "held_delivery", id: held.id, state: "needs_approval",
    });

    const cancelled = await order("cancelled");
    await prisma.heldDelivery.create({
      data: {
        tenantId: fx.tenantId, branchId: fx.mainBranchId, purchaseOrderId: cancelled.id,
        reasons: ["over_delivery"], payload: {}, requestedBy: fx.clerkId, status: "approved",
      },
    });
    expect((await row(cancelled.id)).waitingDelivery).toBeNull();
  });
});
