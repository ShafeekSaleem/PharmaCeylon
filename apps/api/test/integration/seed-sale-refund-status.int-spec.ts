import { randomUUID } from "node:crypto";
import { PrismaClient, SaleStatus } from "@prisma/client";
import { StockService } from "../../src/inventory/stock/stock.service";
import { seedSale, syncSaleRefundStatus } from "../../prisma/seed-helpers";
import { createPrisma, createStockedBatch, createTenant, type TenantFixture } from "./fixtures";

/**
 * Seeded customer returns are written straight into `goods_return`, so the sale has to be given
 * the status a till refund would have left — otherwise Sales history shows a refunded sale as paid.
 */
describe("Seeded sale refund status against PostgreSQL", () => {
  let prisma: PrismaClient;
  let fx: TenantFixture;
  let batchId: string;

  beforeAll(async () => {
    prisma = createPrisma();
    fx = await createTenant(prisma, "seedrefund");
    batchId = await createStockedBatch(prisma, new StockService(), fx, { qty: 50 });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function sale(qty: number, status: SaleStatus = SaleStatus.posted) {
    const created = await seedSale(prisma, {
      tenantId: fx.tenantId,
      branchId: fx.mainBranchId,
      soldBy: fx.clerkId,
      invoiceNo: `INV-IT-${randomUUID().slice(0, 8)}`,
      soldAt: new Date(),
      lines: [{ productId: fx.productId, batchId, qty, unitPrice: "15.00" }],
    });
    if (status !== SaleStatus.posted) {
      await prisma.sale.update({ where: { id: created.id }, data: { status } });
    }
    return created.id;
  }

  async function customerReturn(saleId: string, qty: number, status: "completed" | "draft" = "completed") {
    await prisma.goodsReturn.create({
      data: {
        tenantId: fx.tenantId,
        branchId: fx.mainBranchId,
        returnNumber: `RET-IT-${randomUUID().slice(0, 8)}`,
        type: "customer",
        status,
        customerName: "Walk-in",
        saleId,
        reason: "Unused sealed pack",
        amount: "15.00",
        requestedBy: fx.clerkId,
        items: { create: { tenantId: fx.tenantId, productId: fx.productId, batchId, qty, unitPrice: "15.00" } },
      },
    });
  }

  const statusOf = async (id: string) => (await prisma.sale.findUniqueOrThrow({ where: { id } })).status;

  it("marks a sale part refunded, then refunded once everything has come back", async () => {
    const id = await sale(3);
    await customerReturn(id, 1);
    await syncSaleRefundStatus(prisma, fx.tenantId);
    expect(await statusOf(id)).toBe(SaleStatus.partially_refunded);

    await customerReturn(id, 2);
    await syncSaleRefundStatus(prisma, fx.tenantId);
    expect(await statusOf(id)).toBe(SaleStatus.refunded);
  });

  it("ignores unfinished returns, voided sales and sales with nothing returned", async () => {
    const draft = await sale(2);
    await customerReturn(draft, 2, "draft");
    const voided = await sale(1, SaleStatus.voided);
    await customerReturn(voided, 1);
    const untouched = await sale(1);

    await syncSaleRefundStatus(prisma, fx.tenantId);

    expect(await statusOf(draft)).toBe(SaleStatus.posted);
    expect(await statusOf(voided)).toBe(SaleStatus.voided);
    expect(await statusOf(untouched)).toBe(SaleStatus.posted);
  });

  it("only touches the tenant it is given", async () => {
    const other = await createTenant(prisma, "seedrefund-other");
    const id = await sale(1);
    await customerReturn(id, 1);
    await syncSaleRefundStatus(prisma, other.tenantId);
    expect(await statusOf(id)).toBe(SaleStatus.posted);
    await syncSaleRefundStatus(prisma, fx.tenantId);
    expect(await statusOf(id)).toBe(SaleStatus.refunded);
  });
});
