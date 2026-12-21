import { randomUUID } from "node:crypto";
import {
  PaymentMethod,
  Prisma,
  PrismaClient,
  RoleName,
  SaleStatus,
} from "@prisma/client";
import { StockService } from "../../src/inventory/stock/stock.service";
import { createTenantAwarePrismaProxy } from "../../src/prisma/tenant-aware-prisma.proxy";
import { SaleReadService } from "../../src/sales/sale-read.service";
import type { RequestUser } from "../../src/security/interfaces/authenticated-request.interface";
import {
  createPrisma,
  createStockedBatch,
  createTenant,
  type TenantFixture,
} from "./fixtures";

/**
 * SH1 #530: the Sales tabs and the one status a row shows. The tab counts and the list share
 * one `where`, and "Needs a look" counts the same refund approvals Daily work raises, so both run
 * against PostgreSQL rather than a mock.
 */
const prisma: PrismaClient = createPrisma();
const proxy = createTenantAwarePrismaProxy(prisma);
const permissions = { resolveGrantedKeys: async () => new Set(["sales.view"]) };
const reads = new SaleReadService(proxy as never, permissions as never);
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
/** May view sales but approves nothing: "Needs a look" holds nothing for them. */
const viewer = (tenant: TenantFixture): RequestUser => ({
  ...owner(tenant),
  userId: tenant.clerkId,
  branchRoles: [
    {
      branchId: tenant.mainBranchId,
      role: RoleName.custom,
      roleId: randomUUID(),
    },
  ],
});

async function sale(
  tenant: TenantFixture,
  options: { status?: SaleStatus; offline?: boolean } = {},
): Promise<string> {
  const batchId = await createStockedBatch(prisma, stock, tenant, { qty: 0 });
  const row = await prisma.sale.create({
    data: {
      tenantId: tenant.tenantId,
      branchId: tenant.mainBranchId,
      invoiceNo: `INV-${randomUUID().slice(0, 8)}`,
      status: options.status ?? SaleStatus.posted,
      offlineCommandId: options.offline ? randomUUID() : null,
      subtotal: "100.00",
      grandTotal: "100.00",
      amountPaid: "100.00",
      soldBy: tenant.clerkId,
      items: {
        create: {
          tenantId: tenant.tenantId,
          productId: tenant.productId,
          batchId,
          qty: 1,
          unitPrice: "100.00",
          lineTotal: "100.00",
        },
      },
      payments: {
        create: {
          tenantId: tenant.tenantId,
          method: PaymentMethod.cash,
          amount: "100.00",
        },
      },
    },
  });
  return row.id;
}

function refundRequest(
  tenant: TenantFixture,
  saleId: string,
  approvalRequired: boolean,
) {
  return prisma.saleRefundRequest.create({
    data: {
      tenantId: tenant.tenantId,
      branchId: tenant.mainBranchId,
      saleId,
      requestNumber: `RR-${randomUUID().slice(0, 8)}`,
      lines: [
        {
          productId: tenant.productId,
          batchId: randomUUID(),
          qty: 1,
          unitPrice: "100.00",
          disposition: "restock",
        },
      ],
      amount: new Prisma.Decimal("100.00"),
      reason: "Wrong strength",
      approvalRequired,
      requestedBy: tenant.clerkId,
    },
  });
}

let paid: string;
let refundWaiting: string;
let partRefunded: string;
let refunded: string;
let voided: string;
let offline: string;

beforeAll(async () => {
  fx = await createTenant(prisma, "sales-views");
  other = await createTenant(prisma, "sales-views-other");
  paid = await sale(fx);
  refundWaiting = await sale(fx);
  partRefunded = await sale(fx, { status: SaleStatus.partially_refunded });
  refunded = await sale(fx, { status: SaleStatus.refunded });
  voided = await sale(fx, { status: SaleStatus.voided });
  offline = await sale(fx, { offline: true });
  // Over the approval line: needs a look. Under it: waits at the counter, not for an approver.
  await refundRequest(fx, refundWaiting, true);
  await refundRequest(fx, partRefunded, false);
  // Another pharmacy's sales and refund approvals never count here.
  await sale(other, { status: SaleStatus.voided });
  await refundRequest(other, await sale(other), true);
});
afterAll(() => prisma.$disconnect());

describe("sales history tabs", () => {
  it("counts each tab under the same filters, and only this pharmacy's rows", async () => {
    await expect(
      reads.historyViews(owner(fx), fx.mainBranchId, {}),
    ).resolves.toEqual({
      all: 6,
      refunds: 2,
      voided: 1,
      offline: 1,
      needsLook: 1,
    });
  });

  it("ignores the page's own tab when counting", async () => {
    const counts = await reads.historyViews(owner(fx), fx.mainBranchId, {
      view: "voided",
    });
    expect(counts.all).toBe(6);
  });

  it("lists exactly the rows a tab counts", async () => {
    const ids = async (view: "refunds" | "voided" | "offline") =>
      (await reads.history(owner(fx), fx.mainBranchId, { view })).items
        .map((row) => row.id)
        .sort();
    expect(await ids("refunds")).toEqual([partRefunded, refunded].sort());
    expect(await ids("voided")).toEqual([voided]);
    expect(await ids("offline")).toEqual([offline]);
  });

  it("shows nothing to look at for someone who can't approve refunds or manage the branch", async () => {
    const counts = await reads.historyViews(viewer(fx), fx.mainBranchId, {});
    expect(counts).toMatchObject({ all: 6, needsLook: 0 });
  });
});

describe("needs a look list", () => {
  it("lists the records the tab counts, with the sale and amount, oldest first", async () => {
    const page = await reads.needsLook(owner(fx), fx.mainBranchId);
    const counts = await reads.historyViews(owner(fx), fx.mainBranchId, {});
    expect(page.total).toBe(counts.needsLook);
    expect(page.items).toEqual([
      expect.objectContaining({
        kind: "refund",
        status: "prepared",
        branchId: fx.mainBranchId,
        sale: expect.objectContaining({ id: refundWaiting }),
        amount: 100,
        detail: expect.stringContaining("Wrong strength"),
      }),
    ]);
    expect(page.items[0].id).toBe(`refund:${page.items[0].reference}`);
  });

  it("lists the whole pharmacy for an owner with no branch picked, never another pharmacy", async () => {
    const page = await reads.needsLook(owner(fx), undefined);
    expect(page.items.map((item) => item.sale?.id)).toEqual([refundWaiting]);
  });

  it("is empty for someone who can't approve refunds or manage the branch", async () => {
    await expect(reads.needsLook(viewer(fx), fx.mainBranchId)).resolves.toEqual({
      items: [],
      total: 0,
    });
  });
});

describe("one status per sale row", () => {
  it("puts an open refund ahead of the sale's own status", async () => {
    const { items } = await reads.history(owner(fx), fx.mainBranchId, {});
    const byId = new Map(items.map((row) => [row.id, row.displayStatus]));
    expect(
      Object.fromEntries(
        [paid, refundWaiting, partRefunded, refunded, voided].map((id) => [
          id,
          byId.get(id),
        ]),
      ),
    ).toEqual({
      [paid]: "paid",
      [refundWaiting]: "refund_waiting",
      [partRefunded]: "refund_waiting",
      [refunded]: "refunded",
      [voided]: "voided",
    });
  });

  it("reads a part refund with nothing open as part refunded", async () => {
    await prisma.saleRefundRequest.updateMany({
      where: { tenantId: fx.tenantId, saleId: partRefunded },
      data: {
        status: "cancelled",
        cancelledBy: fx.managerId,
        cancelledAt: new Date(),
      },
    });
    const { items } = await reads.history(owner(fx), fx.mainBranchId, {
      view: "refunds",
    });
    expect(items.find((row) => row.id === partRefunded)?.displayStatus).toBe(
      "part_refunded",
    );
  });
});
