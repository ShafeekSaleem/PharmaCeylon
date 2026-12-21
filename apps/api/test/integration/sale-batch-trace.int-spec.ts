import { randomUUID } from "node:crypto";
import { PrismaClient, RoleName, SaleStatus } from "@prisma/client";
import { StockService } from "../../src/inventory/stock/stock.service";
import { createTenantAwarePrismaProxy } from "../../src/prisma/tenant-aware-prisma.proxy";
import { SaleBatchTraceService } from "../../src/sales/sale-batch-trace.service";
import { SaleReadService } from "../../src/sales/sale-read.service";
import type { RequestUser } from "../../src/security/interfaces/authenticated-request.interface";
import { createPrisma, createStockedBatch, createTenant, type TenantFixture } from "./fixtures";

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
  await prisma.sale.create({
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
  const main = await createStockedBatch(prisma, stock, fx, { qty: 0, batchNo: "AMX-2311" });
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
  const theirs = await createStockedBatch(prisma, stock, other, { qty: 0, batchNo: "AMX-2311" });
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
