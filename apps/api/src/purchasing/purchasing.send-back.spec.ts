import { BadRequestException, ConflictException, ForbiddenException } from "@nestjs/common";
import { PoStatus } from "@prisma/client";
import type { AuditService } from "../audit/audit.service";
import type { ActorAccess } from "../security/access.service";
import { businessMonthBounds, PO_CHANGED_MESSAGE, PurchasingService } from "./purchasing.service";

function approver(userId: string, canSelfApprove = false): ActorAccess {
  return {
    userId,
    permissions: new Set(["purchasing.approve"]),
    roleKeys: ["manager"],
    canSelfApprove,
    has: (key) => key === "purchasing.approve",
  };
}

const seenAt = new Date("2026-12-12T08:00:00.000Z");
const pending = {
  id: "po-1",
  tenantId: "t1",
  branchId: "b1",
  supplierId: "s1",
  poNumber: "PO-0031",
  status: PoStatus.pending_approval,
  createdBy: "u1",
  createdAt: new Date("2026-12-12T07:00:00.000Z"),
  updatedAt: seenAt,
  sentBackAt: null as Date | null,
  sentBackQuestion: null as string | null,
  sentBackBy: null as string | null,
  items: [] as unknown[],
  supplier: {},
  goodsReceipts: [],
};

describe("PurchasingService send back (phone Phase 2)", () => {
  let prisma: {
    purchaseOrder: { findFirst: jest.Mock; updateMany: jest.Mock; count: jest.Mock };
    batch: { findMany: jest.Mock };
    branch: { findFirst: jest.Mock };
    appUser: { findFirst: jest.Mock };
    $queryRaw: jest.Mock;
  };
  let audit: { log: jest.Mock };
  let service: PurchasingService;

  beforeEach(() => {
    prisma = {
      purchaseOrder: {
        findFirst: jest.fn().mockResolvedValue(pending),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        count: jest.fn().mockResolvedValue(1),
      },
      batch: { findMany: jest.fn().mockResolvedValue([]) },
      branch: { findFirst: jest.fn().mockResolvedValue({ timezone: "Asia/Colombo" }) },
      appUser: { findFirst: jest.fn().mockResolvedValue({ fullName: "Kamal Silva" }) },
      $queryRaw: jest.fn().mockResolvedValue([]),
    };
    audit = { log: jest.fn() };
    service = new PurchasingService(
      prisma as never,
      audit as unknown as AuditService,
      {} as never,
      {} as never,
    );
  });

  it("returns a pending order to draft with the question, only as the approver saw it", async () => {
    const result = await service.sendBackPurchaseOrder("t1", "b1", approver("u2"), "po-1", {
      question: "  Why 200 and not 100?  ",
      expectedUpdatedAt: seenAt.toISOString(),
    });
    expect(prisma.purchaseOrder.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        id: "po-1",
        tenantId: "t1",
        branchId: "b1",
        status: { in: [PoStatus.pending_approval] },
        updatedAt: seenAt,
      }),
      data: expect.objectContaining({
        status: PoStatus.draft,
        sentBackQuestion: "Why 200 and not 100?",
        sentBackBy: "u2",
        sentBackAt: expect.any(Date),
        sentBackAnswer: null,
        sentBackAnsweredAt: null,
      }),
    });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        eventName: "purchase_order.sent_back",
        actorUserId: "u2",
        entityId: "po-1",
        payload: { question: "Why 200 and not 100?", raisedBy: "u1" },
      }),
    );
    expect(result.status).toBe(PoStatus.draft);
  });

  it("needs a question", async () => {
    await expect(
      service.sendBackPurchaseOrder("t1", "b1", approver("u2"), "po-1", { question: "   " }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.sendBackPurchaseOrder("t1", "b1", approver("u2"), "po-1", { question: "x".repeat(501) }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.purchaseOrder.updateMany).not.toHaveBeenCalled();
  });

  it("refuses an order that is no longer waiting", async () => {
    prisma.purchaseOrder.findFirst.mockResolvedValue({ ...pending, status: PoStatus.issued });
    await expect(
      service.sendBackPurchaseOrder("t1", "b1", approver("u2"), "po-1", { question: "Why?" }),
    ).rejects.toThrow(/no longer waiting/);
    expect(audit.log).not.toHaveBeenCalled();
  });

  it("refuses when the order changed since the approver read it", async () => {
    prisma.purchaseOrder.findFirst.mockResolvedValue({
      ...pending,
      updatedAt: new Date("2026-12-12T09:00:00.000Z"),
    });
    await expect(
      service.sendBackPurchaseOrder("t1", "b1", approver("u2"), "po-1", {
        question: "Why?",
        expectedUpdatedAt: seenAt.toISOString(),
      }),
    ).rejects.toThrow(PO_CHANGED_MESSAGE);
  });

  it("says it changed when an edit lands between the read and the write", async () => {
    prisma.purchaseOrder.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      service.sendBackPurchaseOrder("t1", "b1", approver("u2"), "po-1", {
        question: "Why?",
        expectedUpdatedAt: seenAt.toISOString(),
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(audit.log).not.toHaveBeenCalled();
  });

  it("follows the self-approval rule: someone who may not approve their own may not send it back", async () => {
    await expect(
      service.sendBackPurchaseOrder("t1", "b1", approver("u1"), "po-1", { question: "Why?" }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.purchaseOrder.updateMany).not.toHaveBeenCalled();
  });

  it("will not issue a sent back draft straight away", async () => {
    prisma.purchaseOrder.findFirst.mockResolvedValue({
      ...pending,
      status: PoStatus.draft,
      sentBackAt: seenAt,
    });
    await expect(service.issuePurchaseOrder("t1", "b1", "u1", "po-1")).rejects.toThrow(
      /sent back with a question/,
    );
    expect(prisma.purchaseOrder.updateMany).not.toHaveBeenCalled();
  });

  it("issues an ordinary draft only if no send back landed meanwhile", async () => {
    prisma.purchaseOrder.findFirst.mockResolvedValue({ ...pending, status: PoStatus.draft });
    await service.issuePurchaseOrder("t1", "b1", "u1", "po-1");
    expect(prisma.purchaseOrder.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: { in: [PoStatus.draft] }, sentBackAt: null }),
      }),
    );
  });

  it("resubmits a sent back draft for approval with the answer", async () => {
    prisma.purchaseOrder.findFirst.mockResolvedValue({
      ...pending,
      status: PoStatus.draft,
      sentBackAt: seenAt,
      sentBackQuestion: "Why?",
      sentBackBy: "u2",
    });
    const result = await service.resubmitPurchaseOrder("t1", "b1", "u1", "po-1", {
      answer: " Two weeks of stock ",
    });
    expect(prisma.purchaseOrder.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({ status: { in: [PoStatus.draft] }, sentBackAt: seenAt }),
      data: expect.objectContaining({
        status: PoStatus.pending_approval,
        sentBackAnswer: "Two weeks of stock",
        sentBackAnsweredAt: expect.any(Date),
      }),
    });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ eventName: "purchase_order.resubmitted", payload: { answered: true } }),
    );
    expect(result.status).toBe(PoStatus.pending_approval);
  });

  it("resubmits only a draft that was sent back", async () => {
    prisma.purchaseOrder.findFirst.mockResolvedValue({ ...pending, status: PoStatus.draft });
    await expect(service.resubmitPurchaseOrder("t1", "b1", "u1", "po-1")).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});

describe("PurchasingService decision details (phone Phase 2)", () => {
  const order = {
    ...pending,
    items: [
      { productId: "p1", unitCost: "12.50", packCost: null, orderedQty: 200, receivedQty: 0, unitsPerPack: 1 },
    ],
    shippingCharges: "0",
    sentBackAt: seenAt,
    sentBackQuestion: "Why 200?",
    sentBackBy: "u2",
    sentBackAnswer: null,
    sentBackAnsweredAt: null,
  };

  function setup() {
    const prisma = {
      purchaseOrder: { findFirst: jest.fn().mockResolvedValue(order) },
      batch: { findMany: jest.fn().mockResolvedValue([]) },
      product: { findMany: jest.fn().mockResolvedValue([]) },
      branch: { findFirst: jest.fn().mockResolvedValue({ timezone: "Asia/Colombo" }) },
      appUser: { findFirst: jest.fn().mockResolvedValue({ fullName: "Kamal Silva" }) },
      $queryRaw: jest
        .fn()
        .mockResolvedValueOnce([
          { product_id: "p1", unit_cost: "11", po_number: "PO-0020", at: new Date("2026-11-30T05:00:00Z") },
        ])
        .mockResolvedValueOnce([{ amount: "45000.5", orders: 3 }]),
    };
    const service = new PurchasingService(prisma as never, { log: jest.fn() } as never, {} as never, {} as never);
    return { prisma, service };
  }

  it("adds last paid per line, this month's spend with the supplier and the send back", async () => {
    const { prisma, service } = setup();
    const po = await service.getPurchaseOrder("t1", "b1", "po-1", { canViewCost: true, insights: true });
    expect(po.items[0]).toMatchObject({
      lastPaid: { unitCost: "11.00", poNumber: "PO-0020", at: "2026-11-30T05:00:00.000Z" },
    });
    expect(po).toMatchObject({
      supplierSpendThisMonth: { amount: "45000.50", orders: 3, basis: "issued_orders" },
      sentBack: {
        question: "Why 200?",
        by: { id: "u2", fullName: "Kamal Silva" },
        answer: null,
      },
    });
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
  });

  it("withholds both money figures without cost access, as it withholds the unit cost", async () => {
    const { prisma, service } = setup();
    const po = await service.getPurchaseOrder("t1", "b1", "po-1", { canViewCost: false, insights: true });
    expect(po.items[0]).toMatchObject({ unitCost: null, lastPaid: null });
    expect(po).toMatchObject({ supplierSpendThisMonth: null });
    expect(po).toHaveProperty("sentBack.question", "Why 200?");
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it("reads none of it for internal callers", async () => {
    const { prisma, service } = setup();
    const po = await service.getPurchaseOrder("t1", "b1", "po-1");
    expect(po).not.toHaveProperty("supplierSpendThisMonth");
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it("counts the month in the branch's time zone", () => {
    // 20:00 UTC on 30 Nov is already 1 Dec in Colombo.
    const bounds = businessMonthBounds("Asia/Colombo", new Date("2026-11-30T20:00:00.000Z"));
    expect(bounds.from.toISOString()).toBe("2026-11-30T18:30:00.000Z");
    expect(bounds.to.toISOString()).toBe("2026-12-31T18:30:00.000Z");
    const december = businessMonthBounds("Asia/Colombo", new Date("2026-12-15T00:00:00.000Z"));
    expect(december.to.toISOString()).toBe("2026-12-31T18:30:00.000Z");
  });
});
