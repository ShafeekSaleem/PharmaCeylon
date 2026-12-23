import { randomUUID } from "node:crypto";
import { NotFoundException } from "@nestjs/common";
import { PaymentMethod, PrismaClient, RoleName } from "@prisma/client";
import { AuditService } from "../../src/audit/audit.service";
import { StockService } from "../../src/inventory/stock/stock.service";
import { createTenantAwarePrismaProxy } from "../../src/prisma/tenant-aware-prisma.proxy";
import { SaleActivityService } from "../../src/sales/sale-activity.service";
import { SaleReadService } from "../../src/sales/sale-read.service";
import type { RequestUser } from "../../src/security/interfaces/authenticated-request.interface";
import { createPrisma, createStockedBatch, createTenant, type TenantFixture } from "./fixtures";

/**
 * SH1 #530 PR 7: a sale's Activity tab. Its own audit events, those of its refund requests, the
 * notes people add, and every receipt reprinted at a counter, newest first and never another
 * pharmacy's.
 */
const prisma: PrismaClient = createPrisma();
const proxy = createTenantAwarePrismaProxy(prisma);
const reads = new SaleReadService(proxy as never, { resolveGrantedKeys: async () => new Set(["sales.view"]) } as never);
const audit = new AuditService(proxy as never);
const activity = new SaleActivityService(proxy as never, reads, audit);
const stock = new StockService();

let fx: TenantFixture;
let other: TenantFixture;
const owner = (tenant: TenantFixture): RequestUser => ({
  userId: tenant.ownerId,
  tenantId: tenant.tenantId,
  tokenVersion: 0,
  email: "owner@it.test",
  fullName: "Owner",
  authMethod: "bearer",
  branchRoles: [{ branchId: tenant.mainBranchId, role: RoleName.owner }],
});

async function sale(tenant: TenantFixture): Promise<string> {
  const batchId = await createStockedBatch(prisma, stock, tenant, { qty: 0 });
  const row = await prisma.sale.create({
    data: {
      tenantId: tenant.tenantId,
      branchId: tenant.mainBranchId,
      invoiceNo: `INV-${randomUUID().slice(0, 8)}`,
      subtotal: "100.00",
      grandTotal: "100.00",
      amountPaid: "100.00",
      soldBy: tenant.clerkId,
      items: {
        create: { tenantId: tenant.tenantId, productId: tenant.productId, batchId, qty: 1, unitPrice: "100.00", lineTotal: "100.00" },
      },
      payments: { create: { tenantId: tenant.tenantId, method: PaymentMethod.cash, amount: "100.00" } },
    },
  });
  await prisma.auditEvent.create({
    data: {
      tenantId: tenant.tenantId,
      branchId: tenant.mainBranchId,
      actorUserId: tenant.clerkId,
      eventName: "sale.posted",
      entityName: "sale",
      entityId: row.id,
      payload: { invoiceNo: row.invoiceNo, grandTotal: "100.00", customerId: null },
      createdAt: new Date(Date.now() - 60_000),
    },
  });
  return row.id;
}

let saleId: string;
let otherSale: string;

beforeAll(async () => {
  fx = await createTenant(prisma, "sale-activity");
  other = await createTenant(prisma, "sale-activity-other");
  saleId = await sale(fx);
  otherSale = await sale(other);
  const request = await prisma.saleRefundRequest.create({
    data: {
      tenantId: fx.tenantId,
      branchId: fx.mainBranchId,
      saleId,
      requestNumber: `RR-${randomUUID().slice(0, 8)}`,
      lines: [{ productId: fx.productId, batchId: randomUUID(), qty: 1, unitPrice: "40.00", disposition: "restock" }],
      amount: "40.00",
      reason: "Wrong strength",
      approvalRequired: true,
      requestedBy: fx.clerkId,
    },
  });
  await prisma.auditEvent.create({
    data: {
      tenantId: fx.tenantId,
      branchId: fx.mainBranchId,
      actorUserId: fx.clerkId,
      eventName: "sale.refund_prepared",
      entityName: "sale_refund_request",
      entityId: request.id,
      payload: { saleId, amount: "40.00", requestNumber: request.requestNumber, approvalId: "hidden" },
      createdAt: new Date(Date.now() - 30_000),
    },
  });
});
afterAll(() => prisma.$disconnect());

it("lists the sale's events and its refund request's, newest first, with only the shown details", async () => {
  const entries = await activity.activity(owner(fx), saleId);
  expect(entries.map((entry) => entry.kind)).toEqual(["sale.refund_prepared", "sale.posted"]);
  expect(entries[0].details).toEqual({ amount: "40.00", requestNumber: expect.any(String) });
  expect(entries[1].actor?.id).toBe(fx.clerkId);
});

it("adds a note that reads once in the activity, and keeps an audit record of it", async () => {
  const note = await activity.addNote(owner(fx), saleId, "  Customer says change was Rs 500 short  ");
  expect(note).toMatchObject({ kind: "sale.note", body: "Customer says change was Rs 500 short" });
  const entries = await activity.activity(owner(fx), saleId);
  expect(entries[0]).toMatchObject({ kind: "sale.note", actor: { id: fx.ownerId } });
  expect(entries.filter((entry) => entry.kind.startsWith("sale.note"))).toHaveLength(1);
  await expect(
    prisma.auditEvent.count({ where: { tenantId: fx.tenantId, entityId: saleId, eventName: "sale.note_added" } }),
  ).resolves.toBe(1);
});

it("counts each reprint at a counter", async () => {
  await expect(activity.recordReprint(owner(fx), fx.mainBranchId, saleId, "Counter 2")).resolves.toEqual({ count: 1 });
  await expect(activity.recordReprint(owner(fx), fx.mainBranchId, saleId, null)).resolves.toEqual({ count: 2 });
  const [latest] = await activity.activity(owner(fx), saleId);
  expect(latest).toMatchObject({ kind: "sale.receipt_reprinted", details: { count: 2, counterLabel: null } });
});

it("never reads, notes or reprints another pharmacy's sale", async () => {
  await expect(activity.activity(owner(fx), otherSale)).rejects.toBeInstanceOf(NotFoundException);
  await expect(activity.addNote(owner(fx), otherSale, "x")).rejects.toBeInstanceOf(NotFoundException);
  await expect(activity.recordReprint(owner(fx), fx.mainBranchId, otherSale, null)).rejects.toBeInstanceOf(
    NotFoundException,
  );
});

it("shows how much a refund paid out and to what, from the payload the till writes", async () => {
  const refundedSale = await sale(fx);
  await prisma.auditEvent.create({
    data: {
      tenantId: fx.tenantId,
      branchId: fx.mainBranchId,
      actorUserId: fx.clerkId,
      eventName: "sale.refunded",
      entityName: "sale",
      entityId: refundedSale,
      // As `SalesService` logs it: refundTotal, and refundedTo as {method, amount} parts.
      payload: {
        refundTotal: "60.00",
        refundedTo: [
          { method: "cash", amount: "40.00" },
          { method: "card", amount: "20.00" },
        ],
        returnNumber: "hidden",
      },
    },
  });
  const [latest] = await activity.activity(owner(fx), refundedSale);
  expect(latest).toMatchObject({
    kind: "sale.refunded",
    details: {
      refundTotal: "60.00",
      refundedTo: [
        { method: "cash", amount: "40.00" },
        { method: "card", amount: "20.00" },
      ],
    },
  });
});

it("gives reprints at the same instant consecutive copy numbers", async () => {
  const busySale = await sale(fx);
  const counts = await Promise.all(
    [1, 2, 3].map(() => activity.recordReprint(owner(fx), fx.mainBranchId, busySale, null)),
  );
  expect(counts.map((c) => c.count).sort()).toEqual([1, 2, 3]);
});

it("holds a counter login to the counter's branch, whatever the person's roles elsewhere", async () => {
  // A manager at both branches, signed in at a counter of the other branch.
  const atCounter: RequestUser = {
    ...owner(fx),
    userId: fx.clerkId,
    branchRoles: [
      { branchId: fx.mainBranchId, role: RoleName.manager },
      { branchId: fx.otherBranchId, role: RoleName.manager },
    ],
    counter: { workSessionId: randomUUID(), branchId: fx.otherBranchId },
  };
  await expect(activity.activity(atCounter, saleId)).rejects.toBeInstanceOf(NotFoundException);
  await expect(activity.addNote(atCounter, saleId, "Not this branch")).rejects.toBeInstanceOf(
    NotFoundException,
  );
  const page = await reads.history(atCounter, fx.otherBranchId, { branchId: "all" });
  expect(page.items.map((row) => row.id)).not.toContain(saleId);
  await expect(reads.history(atCounter, fx.otherBranchId, { branchId: fx.mainBranchId })).rejects.toThrow(
    "You can't view sales at that branch",
  );
  // The same person in the back office still sees both branches.
  const { counter: _counter, ...backOffice } = atCounter;
  expect(await activity.activity(backOffice, saleId)).not.toHaveLength(0);
});
