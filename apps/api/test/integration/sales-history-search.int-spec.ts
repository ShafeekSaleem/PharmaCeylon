import { randomUUID } from "node:crypto";
import { ForbiddenException } from "@nestjs/common";
import { PaymentMethod, PrismaClient, RoleName } from "@prisma/client";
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
 * SH1 #530 PR 6: the one search box. Each reading of the text (receipt, batch, barcode, phone,
 * customer name, amount, card, product) is checked against PostgreSQL, and customer details are
 * only searchable with `customers.view`.
 */
const prisma: PrismaClient = createPrisma();
const proxy = createTenantAwarePrismaProxy(prisma);
let grants = new Set(["sales.view"]);
/** Grants at branches other than the main one, for mixed-role tests. */
let elsewhere = new Set(["sales.view"]);
let mainBranchId = "";
const permissions = {
  resolveGrantedKeys: async (entries: Array<{ branchId: string }>) =>
    entries.every((entry) => entry.branchId === mainBranchId) ? grants : elsewhere,
};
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
const cashier = (tenant: TenantFixture): RequestUser => ({
  ...owner(tenant),
  userId: tenant.clerkId,
  branchRoles: [{ branchId: tenant.mainBranchId, role: RoleName.cashier }],
});

async function sale(
  tenant: TenantFixture,
  options: {
    total: string;
    productId?: string;
    batchNo?: string;
    customerId?: string | null;
    reference?: string | null;
  },
): Promise<string> {
  const batchId = await createStockedBatch(prisma, stock, tenant, {
    qty: 0,
    batchNo: options.batchNo,
  });
  if (options.productId) {
    await prisma.batch.update({
      where: { id: batchId },
      data: { productId: options.productId },
    });
  }
  const row = await prisma.sale.create({
    data: {
      tenantId: tenant.tenantId,
      branchId: tenant.mainBranchId,
      invoiceNo: `INV-${randomUUID().slice(0, 8).toUpperCase()}`,
      subtotal: options.total,
      grandTotal: options.total,
      amountPaid: options.total,
      soldBy: tenant.clerkId,
      customerId: options.customerId ?? null,
      items: {
        create: {
          tenantId: tenant.tenantId,
          productId: options.productId ?? tenant.productId,
          batchId,
          qty: 1,
          unitPrice: options.total,
          lineTotal: options.total,
        },
      },
      payments: {
        create: {
          tenantId: tenant.tenantId,
          method: options.reference ? PaymentMethod.card : PaymentMethod.cash,
          amount: options.total,
          reference: options.reference ?? null,
        },
      },
    },
  });
  return row.id;
}

const ids = async (user: RequestUser, q: string) =>
  (await reads.history(user, fx.mainBranchId, { q })).items
    .map((row) => row.id)
    .sort();

let amoxSale: string;
let batchSale: string;
let cardSale: string;
let ruwanSale: string;
let plain: string;
let intlPhoneSale: string;

beforeAll(async () => {
  fx = await createTenant(prisma, "sales-search");
  other = await createTenant(prisma, "sales-search-other");
  const amox = await prisma.product.create({
    data: {
      tenantId: fx.tenantId,
      sku: `AMX-${randomUUID().slice(0, 6)}`,
      name: "Amoxil 500 mg capsules",
      genericName: "Amoxicillin",
      barcode: "4791234567890",
      rangeStatus: "RANGED",
    },
  });
  const ruwan = await prisma.customer.create({
    data: {
      tenantId: fx.tenantId,
      fullName: "Ruwan Jayawardena",
      phone: "071 482 0937",
    },
  });
  amoxSale = await sale(fx, { total: "1450.00", productId: amox.id });
  batchSale = await sale(fx, { total: "320.00", batchNo: "AMX-2311" });
  cardSale = await sale(fx, { total: "980.50", reference: "APPR-77816610" });
  ruwanSale = await sale(fx, { total: "75.00", customerId: ruwan.id });
  plain = await sale(fx, { total: "44.00" });
  const intl = await prisma.customer.create({
    data: { tenantId: fx.tenantId, fullName: "Nadeesha Perera", phone: "+94771234567" },
  });
  intlPhoneSale = await sale(fx, { total: "61.00", customerId: intl.id });
  // More never-sold register rows matching "amox" than any id cap: the sold one still shows.
  await prisma.product.createMany({
    data: Array.from({ length: 250 }, (_, i) => ({
      tenantId: fx.tenantId,
      sku: `REF-AMX-${i}-${randomUUID().slice(0, 6)}`,
      name: `Amoxil reference ${i}`,
      genericName: "Amoxicillin",
      rangeStatus: "REFERENCE" as const,
    })),
  });
  // The same batch number, product and amount at another pharmacy never match here.
  await sale(other, { total: "1450.00", batchNo: "AMX-2311" });
});
beforeEach(() => {
  grants = new Set(["sales.view"]);
  elsewhere = new Set(["sales.view"]);
  mainBranchId = fx.mainBranchId;
});
afterAll(() => prisma.$disconnect());

describe("one search box", () => {
  it("finds a sale by its receipt number", async () => {
    const invoice = (
      await prisma.sale.findUniqueOrThrow({ where: { id: plain } })
    ).invoiceNo;
    expect(await ids(owner(fx), invoice.toLowerCase())).toEqual([plain]);
  });

  it("finds the sales a batch went out on", async () => {
    expect(await ids(owner(fx), "amx-2311")).toEqual([batchSale]);
  });

  it("finds a product by its name, its generic name or its barcode", async () => {
    expect(await ids(owner(fx), "amoxil")).toEqual([amoxSale]);
    expect(await ids(owner(fx), "AMOXICILLIN")).toEqual([amoxSale]);
    expect(await ids(owner(fx), "4791234567890")).toEqual([amoxSale]);
  });

  it("finds an exact total, with or without a thousands comma", async () => {
    expect(await ids(owner(fx), "1,450")).toEqual([amoxSale]);
    expect(await ids(owner(fx), "980.50")).toEqual([cardSale]);
  });

  it("finds a card payment by its last 4 or its reference", async () => {
    expect(await ids(owner(fx), "6610")).toEqual([cardSale]);
    expect(await ids(owner(fx), "appr-77816610")).toEqual([cardSale]);
  });

  it("finds a customer's sales by phone or name for someone who may see customers", async () => {
    expect(await ids(owner(fx), "0714820937")).toEqual([ruwanSale]);
    expect(await ids(owner(fx), "ruwan")).toEqual([ruwanSale]);
  });

  it("reads a phone the same however it was written or stored", async () => {
    expect(await ids(owner(fx), "+94 71 482 0937")).toEqual([ruwanSale]);
    expect(await ids(owner(fx), "94714820937")).toEqual([ruwanSale]);
    expect(await ids(owner(fx), "077 123 4567")).toEqual([intlPhoneSale]);
  });

  it("doesn't search customer details without customers.view", async () => {
    expect(await ids(cashier(fx), "0714820937")).toEqual([]);
    expect(await ids(cashier(fx), "ruwan")).toEqual([]);
    await expect(
      reads.history(cashier(fx), fx.mainBranchId, {
        customerPhone: "0714820937",
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    grants = new Set(["sales.view", "customers.view"]);
    expect(await ids(cashier(fx), "ruwan")).toEqual([ruwanSale]);
  });

  it("matches nothing, not everything, when the text fits no reading", async () => {
    expect(await ids(owner(fx), "zz")).toEqual([]);
  });

  it("counts the tabs under the same search", async () => {
    const counts = await reads.historyViews(owner(fx), fx.mainBranchId, {
      q: "amx-2311",
    });
    expect(counts.all).toBe(1);
  });
});

describe("export (SH1 PR 8)", () => {
  it("exports exactly the sales the list shows, with customers for someone who may see them", async () => {
    const { csv, count } = await reads.historyExport(owner(fx), fx.mainBranchId, { q: "ruwan" });
    expect(count).toBe(1);
    const lines = csv.trim().split("\r\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("Customer phone");
    expect(lines[1]).toContain("Ruwan Jayawardena");
    expect(lines[1]).toContain(",75.00,");
  });

  it("leaves customer columns out without customers.view", async () => {
    grants = new Set(["sales.view", "sales.export"]);
    const { csv, count } = await reads.historyExport(cashier(fx), fx.mainBranchId, {});
    expect(count).toBe((await reads.history(cashier(fx), fx.mainBranchId, {})).total);
    expect(csv).not.toContain("Customer");
    expect(csv).not.toContain("Ruwan");
  });

  it("never exports another pharmacy's sales", async () => {
    const { csv } = await reads.historyExport(owner(fx), fx.mainBranchId, {
      branchId: "all",
      q: "amx-2311",
    });
    expect(csv.trim().split("\r\n")).toHaveLength(2);
  });

  it("exports only the branches where the caller holds sales.export", async () => {
    const second = await prisma.branch.create({
      data: {
        tenantId: fx.tenantId,
        code: `EXP${randomUUID().slice(0, 4)}`,
        name: "Export Two",
        timezone: "Asia/Colombo",
      },
    });
    const mixed: RequestUser = {
      ...cashier(fx),
      branchRoles: [
        { branchId: fx.mainBranchId, role: RoleName.manager },
        { branchId: second.id, role: RoleName.cashier },
      ],
    };
    grants = new Set(["sales.view", "sales.export"]);
    elsewhere = new Set(["sales.view"]);
    const all = await reads.historyExport(mixed, fx.mainBranchId, { branchId: "all" });
    expect(all.branchIds).toEqual([fx.mainBranchId]);
    expect(all.count).toBe((await reads.history(mixed, fx.mainBranchId, {})).total);
    await expect(
      reads.historyExport(mixed, fx.mainBranchId, { branchId: second.id }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(reads.historyExport(mixed, second.id, {})).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    grants = new Set(["sales.view"]);
    await expect(
      reads.historyExport(mixed, fx.mainBranchId, { branchId: "all" }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await prisma.branch.update({ where: { id: second.id }, data: { isActive: false } });
  });
});
