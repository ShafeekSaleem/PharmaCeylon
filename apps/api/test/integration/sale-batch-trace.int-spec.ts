import { randomUUID } from "node:crypto";
import {
  GoodsReturnStatus,
  GoodsReturnType,
  PrismaClient,
  RoleName,
  SaleStatus,
} from "@prisma/client";
import { StockService } from "../../src/inventory/stock/stock.service";
import { createTenantAwarePrismaProxy } from "../../src/prisma/tenant-aware-prisma.proxy";
import { SaleBatchTraceService } from "../../src/sales/sale-batch-trace.service";
import { SaleReadService } from "../../src/sales/sale-read.service";
import type { RequestUser } from "../../src/security/interfaces/authenticated-request.interface";
import {
  createPrisma,
  createStockedBatch,
  createTenant,
  type TenantFixture,
} from "./fixtures";

/**
 * SH1 #530 PR 9: where one batch went, across the branches the caller may view. A batch moved
 * by transfer is a second batch row with the same number; both count as one trace.
 */
const prisma: PrismaClient = createPrisma();
const proxy = createTenantAwarePrismaProxy(prisma);
let grants: Map<string, Set<string>> | null = null;
const permissions = {
  resolveGrantedKeys: async (entries: Array<{ branchId: string }>) =>
    grants?.get(entries[0]!.branchId) ?? new Set(["sales.view"]),
};
const reads = new SaleReadService(proxy as never, permissions as never);
const traces = new SaleBatchTraceService(proxy as never, reads);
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
  branchRoles: [
    { branchId: tenant.mainBranchId, role: RoleName.owner },
    { branchId: tenant.otherBranchId, role: RoleName.owner },
  ],
});
const mainCashier = (tenant: TenantFixture): RequestUser => ({
  ...owner(tenant),
  userId: tenant.clerkId,
  branchRoles: [{ branchId: tenant.mainBranchId, role: RoleName.cashier }],
});

async function sell(
  tenant: TenantFixture,
  batchId: string,
  branchId: string,
  qty: number,
  options: { customerId?: string; status?: SaleStatus } = {},
) {
  return prisma.sale.create({
    data: {
      tenantId: tenant.tenantId,
      branchId,
      invoiceNo: `INV-${randomUUID().slice(0, 8).toUpperCase()}`,
      subtotal: "15.00",
      grandTotal: "15.00",
      amountPaid: "15.00",
      soldBy: tenant.clerkId,
      customerId: options.customerId ?? null,
      status: options.status ?? SaleStatus.posted,
      items: {
        create: {
          tenantId: tenant.tenantId,
          productId: tenant.productId,
          batchId,
          qty,
          unitPrice: "15.00",
          lineTotal: "15.00",
        },
      },
    },
  });
}

beforeAll(async () => {
  fx = await createTenant(prisma, "batch-trace");
  other = await createTenant(prisma, "batch-trace-other");
  const customer = await prisma.customer.create({
    data: { tenantId: fx.tenantId, fullName: "Gayani S.", phone: "0771112223" },
  });
  const main = await createStockedBatch(prisma, stock, fx, {
    qty: 0,
    batchNo: "AMX-2311",
  });
  // The same batch after a transfer to the other branch.
  const moved = await createStockedBatch(prisma, stock, fx, {
    qty: 0,
    batchNo: "AMX-2311",
    branchId: fx.otherBranchId,
  });
  await sell(fx, main, fx.mainBranchId, 2, { customerId: customer.id });
  await sell(fx, main, fx.mainBranchId, 1, { customerId: customer.id });
  await sell(fx, main, fx.mainBranchId, 3);
  await sell(fx, moved, fx.otherBranchId, 4);
  // A voided sale took nothing out of the shop.
  await sell(fx, main, fx.mainBranchId, 9, { status: SaleStatus.voided });
  // Another pharmacy's batch with the same number never shows here.
  const theirs = await createStockedBatch(prisma, stock, other, {
    qty: 0,
    batchNo: "AMX-2311",
  });
  await sell(other, theirs, other.mainBranchId, 7);
});
beforeEach(() => {
  grants = null;
});
afterAll(() => prisma.$disconnect());

it("adds up every sale of the batch at every branch the owner can view", async () => {
  const { batches, truncated } = await traces.trace(owner(fx), "amx-2311");
  expect(truncated).toBe(false);
  expect(batches).toHaveLength(1);
  expect(batches[0]).toMatchObject({
    batchNo: "AMX-2311",
    sales: 4,
    branches: 2,
    units: 10,
    namedCustomers: 1,
    walkIn: 2,
    quarantined: false,
  });
  expect(batches[0]!.firstSoldAt).not.toBeNull();
});

it("reads only the branches someone may view sales at", async () => {
  const { batches } = await traces.trace(mainCashier(fx), "AMX-2311");
  expect(batches[0]).toMatchObject({ sales: 3, branches: 1, units: 6 });
});

it("finds nothing for a batch number no batch has", async () => {
  expect((await traces.trace(owner(fx), "NOPE-1")).batches).toEqual([]);
});

async function quarantine(batchId: string, qty: number) {
  await prisma.$transaction((tx) =>
    stock.quarantine(
      tx,
      {
        tenantId: fx.tenantId,
        branchId: fx.mainBranchId,
        userId: fx.ownerId,
        referenceId: randomUUID(),
      },
      { productId: fx.productId, batchId, qty, reasonCode: "recall" },
    ),
  );
}

it("calls a batch held only when every unit on hand is in quarantine", async () => {
  const batchId = await createStockedBatch(prisma, stock, fx, {
    qty: 10,
    batchNo: "HLD-501",
  });
  await sell(fx, batchId, fx.mainBranchId, 1);
  await quarantine(batchId, 4);
  expect(
    (await traces.trace(owner(fx), "HLD-501")).batches[0]!.quarantined,
  ).toBe(false);
  await quarantine(batchId, 6);
  expect(
    (await traces.trace(owner(fx), "HLD-501")).batches[0]!.quarantined,
  ).toBe(true);
});

it("doesn't call a sold-out batch held", async () => {
  const batchId = await createStockedBatch(prisma, stock, fx, {
    qty: 0,
    batchNo: "OUT-502",
  });
  await prisma.batch.update({
    where: { id: batchId },
    data: { isQuarantined: true },
  });
  await sell(fx, batchId, fx.mainBranchId, 2);
  expect(
    (await traces.trace(owner(fx), "OUT-502")).batches[0]!.quarantined,
  ).toBe(false);
});

it("takes units brought back on a completed customer return off the units sold", async () => {
  const batchId = await createStockedBatch(prisma, stock, fx, {
    qty: 0,
    batchNo: "RET-503",
  });
  const sale = await sell(fx, batchId, fx.mainBranchId, 5);
  for (const [status, qty] of [
    [GoodsReturnStatus.completed, 2],
    [GoodsReturnStatus.cancelled, 3],
  ] as const) {
    await prisma.goodsReturn.create({
      data: {
        tenantId: fx.tenantId,
        branchId: fx.mainBranchId,
        returnNumber: `RET-${randomUUID().slice(0, 8)}`,
        type: GoodsReturnType.customer,
        status,
        saleId: sale.id,
        requestedBy: fx.ownerId,
        items: {
          create: {
            tenantId: fx.tenantId,
            productId: fx.productId,
            batchId,
            qty,
            unitPrice: "15.00",
          },
        },
      },
    });
  }
  expect((await traces.trace(owner(fx), "RET-503")).batches[0]).toMatchObject({
    sales: 1,
    units: 3,
    returnedUnits: 2,
  });
});

it("lists exactly the batch's sales for Show every sale, voids left out", async () => {
  const [trace] = (await traces.trace(owner(fx), "AMX-2311")).batches;
  const page = await reads.history(owner(fx), undefined, {
    branchId: "all",
    batchNo: "amx-2311",
    productId: trace!.product.id,
  });
  expect(page.total).toBe(trace!.sales);
  const otherProduct = await reads.history(owner(fx), undefined, {
    branchId: "all",
    batchNo: "AMX-2311",
    productId: randomUUID(),
  });
  expect(otherProduct.total).toBe(0);
});
