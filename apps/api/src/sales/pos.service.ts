import { Injectable } from "@nestjs/common";
import { SaleStatus } from "@prisma/client";
import { CategoryTaxonomyService } from "../catalog/category-taxonomy.service";
import { TaxService } from "../pricing/tax.service";
import { PrismaService } from "../prisma/prisma.service";
import { businessToday, safeTimeZone } from "../common/business-date.util";
import { counterQuickKeys } from "../tenant/quick-keys.service";
import { classifyLoyaltyItem, type LoyaltyItemClass } from "../loyalty/loyalty-math";
import { ownedBarcode } from "../products/barcode.util";

const TOP_PRODUCTS_WINDOW_DAYS = 30;
const FREQUENT_ITEMS_WINDOW_DAYS = 90;

export type PosBatch = {
  id: string;
  batchNo: string;
  expiryDate: string;
  sellingPrice: string;
  costPrice: string | null;
  qtyOnHand: number;
  daysToExpiry: number;
  nearExpiry: boolean;
};

export type PosProduct = {
  id: string;
  sku: string;
  name: string;
  barcode: string | null;
  /** Every code that scans as this product, and the units one scan adds (PD1 #559). */
  barcodes: Array<{ code: string; quantity: number }>;
  genericName: string | null;
  brandName: string | null;
  dosageForm: string | null;
  strength: string | null;
  unit: string | null;
  packSize: string | null;
  imageUrl: string | null;
  isControlled: boolean;
  requiresPrescription: boolean;
  /** C1 #397: how loyalty sees the item. Only `retail` gets the member discount. */
  loyaltyClass: LoyaltyItemClass;
  reorderLevel: number;
  qtyOnHand: number;
  stockStatus: "ok" | "low" | "out";
  /** FEFO order — soonest expiry first. */
  batches: PosBatch[];
  /** Units sold at this branch in the last 30 days (drives "Top products"). */
  units30d: number;
  /** Sale lines in the last 90 days (drives "Frequent items"). */
  lines90d: number;
  /** Products most often bought in the same sale here in the last 90 days, best first. */
  pairedWith: string[];
  /** Primary COMMERCIAL category — drives the POS category browsing chips. Null if unclassified. */
  commercialCategoryId: string | null;
  commercialCategoryName: string | null;
  /** The category's department (root ancestor) — what the POS department chips filter by. */
  commercialDepartmentId: string | null;
};

export type PosDepartment = {
  id: string;
  name: string;
  canonicalKey: string | null;
};

function daysBetweenUtc(from: Date, to: Date): number {
  return Math.ceil((to.getTime() - from.getTime()) / 86_400_000);
}

function daysAgo(days: number): Date {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(0, 0, 0, 0);
  return d;
}

/**
 * Read model for the POS screen: everything the cashier needs to scan, price, and
 * validate a cart in one round trip. Quarantined and expired batches are excluded
 * server-side so they can never be added to a cart.
 */
@Injectable()
export class PosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tax: TaxService,
    private readonly categoryTaxonomy: CategoryTaxonomyService,
  ) {}

  async catalog(
    tenantId: string,
    branchId: string,
    opts: { canViewCost?: boolean } = {},
  ) {
    // A till sells at the selling price; what the pharmacy paid is not part of that job, and
    // cashiers do not hold `costs.view`.
    const canViewCost = opts.canViewCost === true;
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { timezone: true },
    });
    const todayUtc = businessToday(safeTimeZone(tenant?.timezone));

    const tenantSettings = await this.prisma.tenantSettings.findUnique({
      where: { tenantId },
      select: { expiryWarningDays: true },
    });
    const nearExpiryDays = tenantSettings?.expiryWarningDays ?? 30;

    const batches = await this.prisma.batch.findMany({
      where: {
        tenantId,
        branchId,
        needsExpiryReview: false,
        expiryDate: { gte: todayUtc },
        product: { isActive: true },
        stock: { is: { onHandQty: { gt: 0 } } },
      },
      select: {
        id: true,
        stock: { select: { onHandQty: true, quarantinedQty: true, reservedQty: true } },
        batchNo: true,
        expiryDate: true,
        sellingPrice: true,
        costPrice: true,
        productId: true,
        product: {
          select: {
            id: true,
            sku: true,
            name: true,
            barcode: true,
            barcodes: {
              select: { code: true, quantity: true },
              orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
            },
            genericName: true,
            brandName: true,
            dosageForm: true,
            strength: true,
            unit: true,
            packSize: true,
            imageUrl: true,
            isControlled: true,
            requiresPrescription: true,
            registrationNo: true,
            nmraReferenceId: true,
            schedule: true,
            reorderLevel: true,
          },
        },
      },
      orderBy: { expiryDate: "asc" },
    });

    // Sellable now: on hand less anything quarantined or promised to a transfer.
    const qtyByBatch = new Map<string, number>(
      batches.map((b) => [
        b.id,
        b.stock ? b.stock.onHandQty - b.stock.quarantinedQty - b.stock.reservedQty : 0,
      ]),
    );

    const [units30d, lines90d, coSoldLines] = await Promise.all([
      this.prisma.saleItem.groupBy({
        by: ["productId"],
        where: {
          tenantId,
          sale: {
            branchId,
            status: { in: [SaleStatus.posted, SaleStatus.partially_refunded] },
            soldAt: { gte: daysAgo(TOP_PRODUCTS_WINDOW_DAYS) },
          },
        },
        _sum: { qty: true },
      }),
      this.prisma.saleItem.groupBy({
        by: ["productId"],
        where: {
          tenantId,
          sale: {
            branchId,
            status: { in: [SaleStatus.posted, SaleStatus.partially_refunded] },
            soldAt: { gte: daysAgo(FREQUENT_ITEMS_WINDOW_DAYS) },
          },
        },
        _count: { _all: true },
      }),
      // Which products leave in the same basket — the till's "Goes together" picks.
      this.prisma.saleItem.findMany({
        where: {
          tenantId,
          sale: {
            branchId,
            status: { in: [SaleStatus.posted, SaleStatus.partially_refunded] },
            soldAt: { gte: daysAgo(FREQUENT_ITEMS_WINDOW_DAYS) },
          },
        },
        select: { saleId: true, productId: true },
        take: 20_000,
      }),
    ]);
    const partnersByProduct = coSoldPartners(coSoldLines);

    const unitsByProduct = new Map(
      units30d.map((r) => [r.productId, r._sum.qty ?? 0]),
    );
    const linesByProduct = new Map(
      lines90d.map((r) => [r.productId, r._count._all]),
    );

    const byProduct = new Map<string, PosProduct>();
    for (const batch of batches) {
      const qtyOnHand = qtyByBatch.get(batch.id) ?? 0;
      if (qtyOnHand <= 0) continue;

      const expiry = new Date(batch.expiryDate);
      const expiryUtc = new Date(
        Date.UTC(
          expiry.getUTCFullYear(),
          expiry.getUTCMonth(),
          expiry.getUTCDate(),
        ),
      );
      const daysToExpiry = daysBetweenUtc(todayUtc, expiryUtc);

      let entry = byProduct.get(batch.productId);
      if (!entry) {
        const p = batch.product;
        entry = {
          id: p.id,
          sku: p.sku,
          name: p.name,
          barcode: ownedBarcode(p),
          barcodes: p.barcodes,
          genericName: p.genericName,
          brandName: p.brandName,
          dosageForm: p.dosageForm,
          strength: p.strength,
          unit: p.unit,
          packSize: p.packSize,
          imageUrl: p.imageUrl,
          isControlled: p.isControlled,
          requiresPrescription: p.requiresPrescription || p.isControlled,
          loyaltyClass: classifyLoyaltyItem(p),
          reorderLevel: p.reorderLevel,
          qtyOnHand: 0,
          stockStatus: "out",
          batches: [],
          units30d: unitsByProduct.get(p.id) ?? 0,
          lines90d: linesByProduct.get(p.id) ?? 0,
          pairedWith: partnersByProduct.get(p.id) ?? [],
          commercialCategoryId: null,
          commercialCategoryName: null,
          commercialDepartmentId: null,
        };
        byProduct.set(batch.productId, entry);
      }

      entry.batches.push({
        id: batch.id,
        batchNo: batch.batchNo,
        expiryDate: batch.expiryDate.toISOString(),
        sellingPrice: batch.sellingPrice.toFixed(2),
        costPrice: canViewCost ? batch.costPrice.toFixed(2) : null,
        qtyOnHand,
        daysToExpiry,
        nearExpiry: daysToExpiry <= nearExpiryDays,
      });
      entry.qtyOnHand += qtyOnHand;
    }

    const productIds = [...byProduct.keys()];
    const [commercialByProduct, departments] = await Promise.all([
      this.categoryTaxonomy.primaryCommercialCategoryByProductIds(
        tenantId,
        productIds,
      ),
      this.prisma.productCategory.findMany({
        where: {
          tenantId,
          dimension: "COMMERCIAL",
          isActive: true,
          parentCategoryId: null,
        },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        select: { id: true, name: true, canonicalKey: true },
      }),
    ]);

    const products = [...byProduct.values()].map((p) => {
      const commercial = commercialByProduct.get(p.id);
      return {
        ...p,
        stockStatus:
          p.qtyOnHand <= 0
            ? ("out" as const)
            : p.reorderLevel > 0 && p.qtyOnHand <= p.reorderLevel
              ? ("low" as const)
              : ("ok" as const),
        commercialCategoryId: commercial?.id ?? null,
        commercialCategoryName: commercial?.name ?? null,
        // Standard template is Department -> Category (2 levels), so the immediate parent is
        // the department; a tenant-added 3rd level (Subcategory) would need a full ancestry
        // walk to reach the department — acceptable simplification for POS browsing chips.
        commercialDepartmentId: commercial
          ? (commercial.parentCategoryId ?? commercial.id)
          : null,
      };
    });
    products.sort((a, b) => a.name.localeCompare(b.name));

    const tenantVatSettings = await this.prisma.tenantSettings.findUnique({
      where: { tenantId },
      select: { vatRatePercent: true, posMaxDiscountPercent: true },
    });
    const effectiveVatRatePercent =
      tenantVatSettings?.vatRatePercent != null
        ? Number(tenantVatSettings.vatRatePercent)
        : this.tax.getVatRatePercent();

    return {
      vatRatePercent: effectiveVatRatePercent,
      /** P2b #103: the line discount anyone selling may give; above it a manager approves. Shown
       *  only — checkout reads the setting again and enforces it. */
      maxDiscountPercent: Number(tenantVatSettings?.posMaxDiscountPercent ?? 10),
      nearExpiryDays,
      products,
      /** UI1 #205: the branch's quick keys (Ctrl + 1–6), in key order. A key whose product isn't in
       *  `products` can't add it now; the counter shows it as unavailable. */
      quickKeys: await counterQuickKeys(this.prisma, tenantId, branchId),
      /** Active COMMERCIAL departments — drives the POS browsing chips (tenant-scoped, never empty departments the tenant hasn't enabled). */
      departments,
    };
  }
}

/**
 * For each product, the products most often in the same sale as it — up to six, best first.
 * Baskets of more than ten products are left out: a big restock order pairs everything with
 * everything and says nothing about what a customer buys together.
 */
function coSoldPartners(lines: Array<{ saleId: string; productId: string }>): Map<string, string[]> {
  const baskets = new Map<string, Set<string>>();
  for (const line of lines) {
    const basket = baskets.get(line.saleId) ?? new Set<string>();
    basket.add(line.productId);
    baskets.set(line.saleId, basket);
  }
  const counts = new Map<string, Map<string, number>>();
  const bump = (a: string, b: string) => {
    const row = counts.get(a) ?? new Map<string, number>();
    row.set(b, (row.get(b) ?? 0) + 1);
    counts.set(a, row);
  };
  for (const basket of baskets.values()) {
    if (basket.size < 2 || basket.size > 10) continue;
    const ids = [...basket];
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        bump(ids[i]!, ids[j]!);
        bump(ids[j]!, ids[i]!);
      }
    }
  }
  const partners = new Map<string, string[]>();
  for (const [id, row] of counts) {
    partners.set(
      id,
      [...row.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([other]) => other),
    );
  }
  return partners;
}
