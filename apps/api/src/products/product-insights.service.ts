import { Injectable } from "@nestjs/common";
import { PoStatus } from "@prisma/client";
import { CategoryTaxonomyService } from "../catalog/category-taxonomy.service";
import { classifyMedicine } from "../catalog/deterministic-medicine-classifier";
import { PrismaService } from "../prisma/prisma.service";
import { lowOrOutProductIds, productViewWhere } from "./product-query.util";
import { guessRetailCategory } from "./retail-category-guess";
import { openUnknownBarcodes } from "./unknown-barcode.service";

const SALES_DAYS = 30;
/** Orders a supplier still has to deliver. */
const ON_ORDER: PoStatus[] = [PoStatus.issued, PoStatus.partially_received];

/** Read-only figures for the Products pages (PD1 #559). */
@Injectable()
export class ProductInsightsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly taxonomy: CategoryTaxonomyService,
  ) {}

  /** The header line and the quick views' counts: everything the pharmacy sells. */
  async summary(tenantId: string, branchId: string | undefined) {
    const range = { tenantId, claimedBy: null, rangeStatus: "RANGED" as const };
    const count = async (view: "medicine" | "no_barcode" | "no_price") =>
      this.prisma.product.count({ where: { ...range, AND: [await productViewWhere(this.prisma, tenantId, branchId, view)] } });
    const [total, reference, medicines, noBarcode, noPrice, low, unknownBarcodes] = await Promise.all([
      this.prisma.product.count({ where: range }),
      this.prisma.product.count({ where: { ...range, rangeStatus: "REFERENCE" } }),
      count("medicine"), count("no_barcode"), count("no_price"),
      branchId ? lowOrOutProductIds(this.prisma, tenantId, branchId).then((ids) => ids.length) : null,
      openUnknownBarcodes(this.prisma, tenantId),
    ]);
    return { total, reference, medicines, otherItems: total - medicines, lowOrOut: low, noBarcode, noPrice, unknownBarcodes };
  }

  async guessCategory(tenantId: string, name: string, genericName?: string) {
    const key = genericName !== undefined
      ? classifyMedicine(genericName || null, name, null, null)?.canonicalKey
      : guessRetailCategory(name);
    const categoryId = key ? (await this.taxonomy.commercialCanonicalIds(tenantId)).get(key) : undefined;
    if (!categoryId) return { category: null };
    const category = await this.prisma.productCategory.findFirst({
      where: { id: categoryId, tenantId, isActive: true },
      select: { id: true, name: true, parentCategoryId: true },
    });
    return { category };
  }

  /** What sold in 30 days, how long the stock lasts at that pace, and what is on its way. */
  async product(
    tenantId: string, branchId: string | undefined, productId: string,
    opts: { canViewSales: boolean; canViewSuppliers: boolean; canViewPurchasing: boolean },
  ) {
    const since = new Date(Date.now() - SALES_DAYS * 86_400_000);
    const [branches, batches, sold, onOrder, suppliers] = await Promise.all([
      this.prisma.branch.findMany({
        where: { tenantId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true },
      }),
      this.prisma.batch.findMany({
        where: { tenantId, productId, stock: { onHandQty: { gt: 0 } } },
        orderBy: [{ expiryDate: "asc" }, { id: "asc" }],
        select: { branchId: true, batchNo: true, expiryDate: true, stock: { select: { onHandQty: true } } },
      }),
      this.prisma.$queryRaw<Array<{ branchId: string; units: number; amount: string }>>`
        SELECT s.branch_id AS "branchId", SUM(i.qty)::int AS units, SUM(i.line_total)::text AS amount
        FROM sale_item i JOIN sale s ON s.id = i.sale_id AND s.tenant_id = i.tenant_id
        WHERE i.tenant_id = ${tenantId}::uuid AND i.product_id = ${productId}::uuid
          AND s.sold_at >= ${since} AND s.status IN ('posted', 'partially_refunded')
        GROUP BY s.branch_id`,
      this.prisma.purchaseOrderItem.findMany({
        where: { tenantId, productId, purchaseOrder: { status: { in: ON_ORDER } } },
        select: { orderedQty: true, receivedQty: true, purchaseOrder: { select: { branchId: true } } },
      }),
      opts.canViewSuppliers
        ? this.prisma.supplierProductPrice.findFirst({
            where: { tenantId, productId, supplier: { isActive: true } },
            orderBy: [{ lastPurchasedAt: { sort: "desc", nulls: "last" } }, { updatedAt: "desc" }],
            select: { supplier: { select: { id: true, name: true } } },
          })
        : null,
    ]);
    const soldAt = new Map(sold.map((row) => [row.branchId, row]));
    const here = branchId ? soldAt.get(branchId) : undefined;
    return {
      sold30Days: branchId
        ? { units: here?.units ?? 0, amount: opts.canViewSales ? (here?.amount ?? "0.00") : null }
        : null,
      usualSupplier: suppliers?.supplier ?? null,
      branches: branches.map((branch) => {
        const held = batches.filter((b) => b.branchId === branch.id);
        const qty = held.reduce((sum, b) => sum + (b.stock?.onHandQty ?? 0), 0);
        const perDay = (soldAt.get(branch.id)?.units ?? 0) / SALES_DAYS;
        return {
          branchId: branch.id,
          branchName: branch.name,
          qty,
          batchCount: held.length,
          nextExpiry: held[0]
            ? { batchNo: held[0].batchNo, expiryDate: held[0].expiryDate.toISOString().slice(0, 10) }
            : null,
          /** Null when nothing sold in the period, so there is no pace to divide by. */
          daysLeft: qty > 0 && perDay > 0 ? Math.floor(qty / perDay) : null,
          /** Null for someone who can't see purchase orders. */
          onOrder: opts.canViewPurchasing
            ? onOrder
                .filter((line) => line.purchaseOrder.branchId === branch.id)
                .reduce((sum, line) => sum + Math.max(0, line.orderedQty - line.receivedQty), 0)
            : null,
        };
      }),
    };
  }
}
