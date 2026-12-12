import { BadRequestException, ConflictException, ForbiddenException } from "@nestjs/common";
import { PoStatus } from "@prisma/client";
import { AuditService } from "../audit/audit.service";
import type { ActorAccess } from "../security/access.service";
import { PO_CHANGED_MESSAGE, PurchasingService } from "./purchasing.service";

function approver(userId: string, canSelfApprove = false): ActorAccess {
  return {
    userId,
    permissions: new Set(["purchasing.approve"]),
    roleKeys: ["inventory_clerk"],
    canSelfApprove,
    has: (key) => key === "purchasing.approve",
  };
}

describe("PurchasingService", () => {
  let prisma: Record<string, unknown>;
  let audit: AuditService;
  let service: PurchasingService;
  const access = {
    userId: "u1",
    permissions: new Set(["purchasing.receive"]),
    roleKeys: ["inventory_clerk"],
    canSelfApprove: false,
    has: (key: string) => key === "purchasing.receive",
  } as unknown as ActorAccess;

  beforeEach(() => {
    prisma = {
      idempotencyRecord: { findUnique: jest.fn().mockResolvedValue(null) },
      purchaseOrder: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        count: jest.fn(),
        create: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      goodsReceipt: { count: jest.fn(), findFirst: jest.fn() },
      batch: { findMany: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) => {
        const tx = {
          $queryRaw: jest.fn().mockResolvedValue([{ id: "po-1" }]),
          documentSequence: {
            findUnique: jest.fn().mockResolvedValue(null),
            create: jest.fn(),
            update: jest.fn(),
          },
          purchaseOrder: prisma.purchaseOrder,
          goodsReceipt: {
            ...(prisma.goodsReceipt as object),
            create: jest.fn().mockResolvedValue({ id: "gr-new" }),
            findMany: jest.fn().mockResolvedValue([]),
          },
          goodsReceiptItem: { create: jest.fn() },
          batch: { create: jest.fn().mockResolvedValue({ id: "batch-1" }) },
          stockLedger: { create: jest.fn() },
          idempotencyRecord: { create: jest.fn() },
        };
        return fn(tx);
      }),
    };
    audit = { log: jest.fn() } as unknown as AuditService;
    service = new PurchasingService(prisma as never, audit, {} as never, {} as never);
  });

  it("listPurchaseOrders says which orders have a delivery waiting to be booked in", async () => {
    (prisma.purchaseOrder as { findMany: jest.Mock }).findMany.mockResolvedValue([
      {
        id: "po-1",
        status: PoStatus.issued,
        items: [],
        preparedReceipts: [],
        heldDeliveries: [{ id: "hd-1", status: "approved", requestedAt: new Date("2026-11-12T04:00:00.000Z") }],
      },
      {
        id: "po-2",
        status: PoStatus.partially_received,
        items: [],
        preparedReceipts: [{ id: "pr-1", status: "draft", preparedAt: new Date("2026-11-13T04:00:00.000Z") }],
        heldDeliveries: [],
      },
      // A cancelled order never shows a waiting delivery, whatever is still attached to it.
      {
        id: "po-3",
        status: PoStatus.cancelled,
        items: [],
        preparedReceipts: [{ id: "pr-2", status: "approved", preparedAt: new Date("2026-11-13T04:00:00.000Z") }],
        heldDeliveries: [],
      },
    ]);

    const rows = (await service.listPurchaseOrders("t1", "b1")) as Array<Record<string, unknown>>;

    expect(rows[0].waitingDelivery).toEqual({
      source: "held_delivery",
      id: "hd-1",
      state: "at_counter",
      since: "2026-11-12T04:00:00.000Z",
    });
    expect(rows[1].waitingDelivery).toMatchObject({ source: "prepared_receipt", state: "needs_approval" });
    expect(rows[2].waitingDelivery).toBeNull();
    // The raw delivery rows stay out of the list payload.
    expect(rows[0]).not.toHaveProperty("heldDeliveries");
    expect(rows[1]).not.toHaveProperty("preparedReceipts");
    const query = (prisma.purchaseOrder as { findMany: jest.Mock }).findMany.mock.calls[0][0];
    expect(query.include.preparedReceipts.where).toEqual({ tenantId: "t1", status: { in: ["draft", "approved"] } });
    expect(query.include.heldDeliveries.where).toEqual({
      tenantId: "t1",
      status: { in: ["awaiting_approval", "approved"] },
    });
  });

  it("issuePurchaseOrder records when the order went to the supplier", async () => {
    (prisma.purchaseOrder as { findFirst: jest.Mock }).findFirst.mockResolvedValue({
      id: "po-1",
      tenantId: "t1",
      branchId: "b1",
      status: PoStatus.draft,
      items: [],
      supplier: {},
      goodsReceipts: [],
    });
    await service.issuePurchaseOrder("t1", "b1", "u1", "po-1");
    expect((prisma.purchaseOrder as { updateMany: jest.Mock }).updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: PoStatus.issued, issuedAt: expect.any(Date) } }),
    );
  });

  it("cancelPurchaseOrder rejects when PO already has receipts (partial)", async () => {
    (prisma.purchaseOrder as { findFirst: jest.Mock }).findFirst.mockResolvedValue({
      id: "po-1",
      tenantId: "t1",
      branchId: "b1",
      status: PoStatus.partially_received,
      items: [],
      supplier: {},
      goodsReceipts: [{ id: "gr-1" }],
    });

    await expect(service.cancelPurchaseOrder("t1", "b1", "u1", "po-1")).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it("cancelPurchaseOrder succeeds for issued PO without receipts", async () => {
    (prisma.purchaseOrder as { findFirst: jest.Mock }).findFirst.mockResolvedValue({
      id: "po-1",
      tenantId: "t1",
      branchId: "b1",
      status: PoStatus.issued,
      items: [],
      supplier: {},
      goodsReceipts: [],
    });
    (prisma.purchaseOrder as { updateMany: jest.Mock }).updateMany.mockResolvedValue({ count: 1,
      id: "po-1",
      status: PoStatus.cancelled,
    });

    const res = await service.cancelPurchaseOrder("t1", "b1", "u1", "po-1");
    expect(res).not.toBeNull();
    expect(res!.status).toBe(PoStatus.cancelled);
    expect(audit.log as jest.Mock).toHaveBeenCalled();
  });

  it("cancelPurchaseOrder rejects when PO is short-closed", async () => {
    (prisma.purchaseOrder as { findFirst: jest.Mock }).findFirst.mockResolvedValue({
      id: "po-1",
      tenantId: "t1",
      branchId: "b1",
      status: PoStatus.short_closed,
      items: [],
      supplier: {},
      goodsReceipts: [{ id: "gr-1" }],
    });

    await expect(service.cancelPurchaseOrder("t1", "b1", "u1", "po-1")).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it("issuePurchaseOrder rejects pending_approval", async () => {
    (prisma.purchaseOrder as { findFirst: jest.Mock }).findFirst.mockResolvedValue({
      id: "po-1",
      tenantId: "t1",
      branchId: "b1",
      status: PoStatus.pending_approval,
      items: [],
      supplier: {},
      goodsReceipts: [],
    });

    await expect(service.issuePurchaseOrder("t1", "b1", "u1", "po-1")).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it("approvePurchaseOrder issues pending_approval PO", async () => {
    (prisma.purchaseOrder as { findFirst: jest.Mock }).findFirst.mockResolvedValue({
      id: "po-1",
      tenantId: "t1",
      branchId: "b1",
      status: PoStatus.pending_approval,
      items: [],
      supplier: {},
      goodsReceipts: [],
    });
    (prisma.purchaseOrder as { updateMany: jest.Mock }).updateMany.mockResolvedValue({ count: 1,
      id: "po-1",
      status: PoStatus.issued,
    });

    const res = await service.approvePurchaseOrder("t1", "b1", approver("u2"), "po-1");
    expect(res!.status).toBe(PoStatus.issued);
    expect((prisma.purchaseOrder as { updateMany: jest.Mock }).updateMany).toHaveBeenCalledWith({
      // The status is part of the write, so a cancel landing first leaves nothing to approve.
      where: {
        id: "po-1",
        tenantId: "t1",
        branchId: "b1",
        status: { in: [PoStatus.pending_approval] },
      },
      // Approving sends the order to the supplier, so it records when (the list's "Issued 6 Nov").
      data: { status: PoStatus.issued, issuedAt: expect.any(Date) },
    });
    expect(audit.log as jest.Mock).toHaveBeenCalledWith(
      expect.objectContaining({ eventName: "purchase_order.approved" }),
    );
  });

  describe("self-approval", () => {
    const pending = {
      id: "po-1",
      tenantId: "t1",
      branchId: "b1",
      status: PoStatus.pending_approval,
      createdBy: "u1",
      items: [],
      supplier: {},
      goodsReceipts: [],
    };

    it("refuses an approver whose role may not approve their own order", async () => {
      (prisma.purchaseOrder as { findFirst: jest.Mock }).findFirst.mockResolvedValue(pending);
      await expect(
        service.approvePurchaseOrder("t1", "b1", approver("u1", false), "po-1"),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect((prisma.purchaseOrder as { updateMany: jest.Mock }).updateMany).not.toHaveBeenCalled();
    });

    it("lets a role in the self-approval list approve its own order, and records that it did", async () => {
      (prisma.purchaseOrder as { findFirst: jest.Mock }).findFirst.mockResolvedValue(pending);
      await service.approvePurchaseOrder("t1", "b1", approver("u1", true), "po-1");
      expect(audit.log as jest.Mock).toHaveBeenCalledWith(
        expect.objectContaining({
          eventName: "purchase_order.approved",
          payload: { selfApproved: true },
        }),
      );
    });

    it("refuses to approve an order that stopped waiting for approval meanwhile", async () => {
      (prisma.purchaseOrder as { findFirst: jest.Mock }).findFirst.mockResolvedValue(pending);
      (prisma.purchaseOrder as { updateMany: jest.Mock }).updateMany.mockResolvedValue({ count: 0 });
      (prisma.purchaseOrder as { count: jest.Mock }).count.mockResolvedValue(1);
      await expect(
        service.approvePurchaseOrder("t1", "b1", approver("u2"), "po-1"),
      ).rejects.toThrow(/no longer waiting for approval/);
      expect(audit.log as jest.Mock).not.toHaveBeenCalled();
    });
  });

  describe("an approver's copy of the order (M2 #398 Phase 3)", () => {
    const seenAt = new Date("2026-12-12T08:00:00.000Z");
    const pending = {
      id: "po-1",
      tenantId: "t1",
      branchId: "b1",
      status: PoStatus.pending_approval,
      createdBy: "u1",
      updatedAt: seenAt,
      items: [],
      supplier: {},
      goodsReceipts: [],
    };
    const po = () =>
      prisma.purchaseOrder as { findFirst: jest.Mock; updateMany: jest.Mock; count: jest.Mock };

    it("issues only the order the approver saw: the edit time is part of the write", async () => {
      po().findFirst.mockResolvedValue(pending);
      await service.approvePurchaseOrder("t1", "b1", approver("u2"), "po-1", {
        expectedUpdatedAt: seenAt.toISOString(),
      });
      expect(po().updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: { in: [PoStatus.pending_approval] },
            updatedAt: seenAt,
          }),
        }),
      );
    });

    it("says the order changed when it is edited between reading and the write", async () => {
      po().findFirst.mockResolvedValue(pending);
      po().updateMany.mockResolvedValue({ count: 0 });
      po().count.mockResolvedValue(1);
      await expect(
        service.approvePurchaseOrder("t1", "b1", approver("u2"), "po-1", {
          expectedUpdatedAt: seenAt.toISOString(),
        }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(audit.log as jest.Mock).not.toHaveBeenCalled();
    });

    it("says the order changed when the copy is already older than the order", async () => {
      po().findFirst.mockResolvedValue({ ...pending, updatedAt: new Date("2026-12-12T09:00:00Z") });
      await expect(
        service.approvePurchaseOrder("t1", "b1", approver("u2"), "po-1", {
          expectedUpdatedAt: seenAt.toISOString(),
        }),
      ).rejects.toThrow(PO_CHANGED_MESSAGE);
      expect(po().updateMany).not.toHaveBeenCalled();
    });

    it("records the reason when an approver rejects with one", async () => {
      po().findFirst.mockResolvedValue(pending);
      await service.rejectPurchaseOrder("t1", "b1", "u2", "po-1", "Amount is wrong");
      expect(audit.log as jest.Mock).toHaveBeenCalledWith(
        expect.objectContaining({
          eventName: "purchase_order.rejected",
          payload: { reason: "Amount is wrong" },
        }),
      );
    });
  });

  it("receiveGoods returns replay when idempotency key already committed", async () => {
    (prisma.idempotencyRecord as { findUnique: jest.Mock }).findUnique.mockResolvedValue({
      resourceId: "gr-replay",
    });
    (prisma.goodsReceipt as { findFirst: jest.Mock }).findFirst.mockResolvedValue({
      id: "gr-replay",
      purchaseOrderId: "00000000-0000-0000-0000-000000000001",
      items: [],
    });

    const dto = {
      purchaseOrderId: "00000000-0000-0000-0000-000000000001",
      receivedOn: "2026-01-15",
      lines: [
        {
          productId: "00000000-0000-0000-0000-000000000002",
          batchNo: "B1",
          expiryDate: "2027-01-01",
          receivedQty: 1,
          costPrice: "10.00",
          sellingPrice: "12.00",
        },
      ],
    };

    const res = await service.receiveGoods("t1", "b1", "u1", access, dto, "idem-key-1");
    expect(res).toEqual({
      id: "gr-replay",
      purchaseOrderId: "00000000-0000-0000-0000-000000000001",
      items: [],
    });
    expect(prisma.$transaction as jest.Mock).not.toHaveBeenCalled();
  });

  it("receiveGoods rejects idempotency replay when PO differs", async () => {
    (prisma.idempotencyRecord as { findUnique: jest.Mock }).findUnique.mockResolvedValue({
      resourceId: "gr-replay",
    });
    (prisma.goodsReceipt as { findFirst: jest.Mock }).findFirst.mockResolvedValue({
      id: "gr-replay",
      purchaseOrderId: "00000000-0000-0000-0000-000000000099",
      items: [],
    });

    const dto = {
      purchaseOrderId: "00000000-0000-0000-0000-000000000001",
      receivedOn: "2026-01-15",
      lines: [
        {
          productId: "00000000-0000-0000-0000-000000000002",
          batchNo: "B1",
          expiryDate: "2027-01-01",
          receivedQty: 1,
          costPrice: "10.00",
          sellingPrice: "12.00",
        },
      ],
    };

    await expect(service.receiveGoods("t1", "b1", "u1", access, dto, "idem-key-1")).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
