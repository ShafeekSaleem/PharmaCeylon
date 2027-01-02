import { barcodeVariants } from "./barcode.util";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";

export type ProductFilterQuery = {
  q?: string;
  dosageForm?: string;
  brandName?: string;
  schedule?: string;
  isControlled?: string;
  /** When true, only products that require a prescription (or are controlled). */
  requiresPrescription?: boolean;
  status?: string;
  /**
   * "RANGED" (the shop's own products), "REFERENCE" (imported registry rows kept for
   * lookup), or "all". Distinct from `status`, which is the pharmacist-owned enabled flag —
   * a product can be RANGED and inactive (a discontinued line).
   */
  rangeStatus?: string;
  lowStock?: boolean;
  /** Form group / Registration type category ids (regulatory dimensions, OR-matched together). */
  categoryId?: string;
  /**
   * Commercial ("Category" on the Products page) category id(s). Selecting a department
   * matches every product under any of its descendant categories — expanded server-side via
   * `expandCommercialCategoryIds`. Combined with `categoryId`/`schedule` as an independent AND
   * clause so "Category" + "Schedule" + "Form group" can be combined orthogonally.
   */
  commercialCategoryId?: string;
  tagId?: string;
  /**
   * Products created by one import run. Not part of the filter panel — it exists so the
   * completion screen's "View imported products" is a real link rather than a link to the
   * whole catalog, and so an import's effect stays inspectable afterwards.
   */
  importId?: string;
  /** One of the quick views above the Products list. */
  view?: ProductView | QuickEditView;
};

/** PD1 #559: the quick views above the Products list. */
export const PRODUCT_VIEWS = ["medicine", "other", "low", "no_barcode", "no_price"] as const;
export type ProductView = (typeof PRODUCT_VIEWS)[number];
export const isProductView = (value: string | undefined): value is ProductView =>
  PRODUCT_VIEWS.includes(value as ProductView);

/** Two more on Quick edit. Low margin gives away costs, so only its own route takes them. */
export const QUICK_EDIT_VIEWS = ["over_max", "low_margin"] as const;
export type QuickEditView = (typeof QUICK_EDIT_VIEWS)[number];
export const isQuickEditView = (value: string | undefined): value is QuickEditView =>
  QUICK_EDIT_VIEWS.includes(value as QuickEditView);
/** Below this share of the price left after cost, a margin is worth a look. */
export const LOW_MARGIN_PERCENT = 15;

const SEARCH_WORD_LIMIT = 8;

/** "amoxicillin 500" finds "Amoxicillin capsules 500 mg": every word has to be somewhere. */
export function searchWords(q: string | undefined): string[] {
  return [...new Set((q ?? "").trim().split(/\s+/).filter(Boolean))].slice(0, SEARCH_WORD_LIMIT);
}

function searchWordWhere(tenantId: string, word: string): Prisma.ProductWhereInput {
  const has = { contains: word, mode: "insensitive" as const };
  // A 12-digit UPC and its 13-digit EAN are one code; which one a scanner sends depends on its setup.
  const spellings = barcodeVariants(word).filter((code) => code !== word);
  return {
    OR: [
      { name: has },
      { sku: has },
      { barcode: has },
      { barcodes: { some: { tenantId, code: has } } },
      ...(spellings.length
        ? [{ barcode: { in: spellings } }, { barcodes: { some: { tenantId, code: { in: spellings } } } }]
        : []),
      { brandName: has },
      { genericName: has },
      { manufacturer: has },
      { strength: has },
      { registrationNo: has },
      { dossierNo: has },
      { aliases: { some: { tenantId, aliasText: has } } },
    ],
  };
}

/**
 * Filed under Medicines, or filed nowhere and described like one: the same rule the forms use to
 * decide which questions to ask.
 */
export async function medicineWhere(prisma: PrismaService, tenantId: string): Promise<Prisma.ProductWhereInput> {
  const department = await prisma.productCategory.findFirst({
    where: { tenantId, dimension: "COMMERCIAL", canonicalKey: "MEDICINES", parentCategoryId: null },
    select: { id: true },
  });
  const ids = department ? await expandCommercialCategoryIds(prisma, tenantId, [department.id]) : [];
  return {
    OR: [
      { categoryMaps: { some: { tenantId, dimension: "COMMERCIAL", isPrimary: true, categoryId: { in: ids } } } },
      {
        categoryMaps: { none: { tenantId, dimension: "COMMERCIAL", isPrimary: true } },
        OR: [
          { registrationNo: { not: null } }, { genericName: { not: null } },
          { dosageForm: { not: null } }, { strength: { not: null } },
        ],
      },
    ],
  };
}

/** Out of stock at the branch, or at or below the reorder level. Discontinued products aren't. */
export async function lowOrOutProductIds(prisma: PrismaService, tenantId: string, branchId: string): Promise<string[]> {
  const rows = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT p.id
    FROM product p
    LEFT JOIN batch_stock s ON s.tenant_id = p.tenant_id AND s.product_id = p.id AND s.branch_id = ${branchId}::uuid
    WHERE p.tenant_id = ${tenantId}::uuid AND p.range_status = 'RANGED' AND p.is_active
    GROUP BY p.id, p.reorder_level
    HAVING COALESCE(SUM(s.on_hand_qty), 0) <= p.reorder_level`;
  return rows.map((row) => row.id);
}

export async function productViewWhere(
  prisma: PrismaService, tenantId: string, branchId: string | undefined, view: ProductView | QuickEditView,
): Promise<Prisma.ProductWhereInput> {
  switch (view) {
    case "medicine":
      return medicineWhere(prisma, tenantId);
    case "other":
      return { NOT: await medicineWhere(prisma, tenantId) };
    case "low":
      return { id: { in: branchId ? await lowOrOutProductIds(prisma, tenantId, branchId) : [] } };
    case "no_barcode":
      return { barcodes: { none: { tenantId } } };
    case "no_price":
      // A branch may have its own price before the shared one is set.
      return {
        sellingPrice: null,
        ...(branchId ? { branchPrices: { none: { tenantId, branchId } } } : {}),
      };
    case "over_max": {
      const rows = await prisma.$queryRaw<Array<{ id: string }>>`
        SELECT p.id FROM product p
        WHERE p.tenant_id = ${tenantId}::uuid AND p.range_status = 'RANGED' AND p.max_retail_price IS NOT NULL
          AND (p.selling_price > p.max_retail_price OR EXISTS (
            SELECT 1 FROM product_branch_price b
            WHERE b.tenant_id = p.tenant_id AND b.product_id = p.id AND b.selling_price > p.max_retail_price))`;
      return { id: { in: rows.map((row) => row.id) } };
    }
    case "low_margin": {
      const rows = await prisma.$queryRaw<Array<{ id: string }>>`
        SELECT p.id FROM product p
        JOIN LATERAL (
          SELECT b.cost_price FROM batch b
          WHERE b.tenant_id = p.tenant_id AND b.product_id = p.id AND b.cost_price > 0
          ORDER BY b.received_at DESC, b.id LIMIT 1
        ) c ON true
        WHERE p.tenant_id = ${tenantId}::uuid AND p.range_status = 'RANGED' AND p.selling_price > 0
          AND (p.selling_price - c.cost_price) / p.selling_price * 100 < ${LOW_MARGIN_PERCENT}`;
      return { id: { in: rows.map((row) => row.id) } };
    }
  }
}

/**
 * Expand a set of COMMERCIAL category ids to include all their descendants, so selecting a
 * department (e.g. "Medicines") matches products filed under any of its categories/
 * subcategories. Loads the tenant's full COMMERCIAL tree once (small, cacheable-sized dataset)
 * rather than recursing per id.
 */
export async function expandCommercialCategoryIds(
  prisma: PrismaService,
  tenantId: string,
  ids: string[],
): Promise<string[]> {
  if (ids.length === 0) return [];
  const all = await prisma.productCategory.findMany({
    where: { tenantId, dimension: "COMMERCIAL" },
    select: { id: true, parentCategoryId: true },
  });
  const childrenByParent = new Map<string, string[]>();
  for (const c of all) {
    if (!c.parentCategoryId) continue;
    const list = childrenByParent.get(c.parentCategoryId) ?? [];
    list.push(c.id);
    childrenByParent.set(c.parentCategoryId, list);
  }
  const result = new Set<string>();
  const stack = [...ids];
  while (stack.length) {
    const id = stack.pop()!;
    if (result.has(id)) continue;
    result.add(id);
    for (const child of childrenByParent.get(id) ?? []) stack.push(child);
  }
  return [...result];
}

export type FacetExclude =
  | "dosageForm"
  | "brandName"
  | "schedule"
  | "status"
  | "rangeStatus"
  | "isControlled"
  | "requiresPrescription";

export type ProductWhereResult = {
  where: Prisma.ProductWhereInput;
  isEmpty: boolean;
};

const EMPTY_WHERE = (tenantId: string): ProductWhereResult => ({
  where: { tenantId, id: { in: [] } },
  isEmpty: true,
});

export function parseCsv(value?: string): string[] {
  if (!value?.trim()) return [];
  return [
    ...new Set(
      value
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ];
}

/**
 * Branch-scoped low-stock ids: only products with positive ledger qty at the
 * branch are considered (avoids loading the full tenant catalog).
 */
export async function lowStockProductIds(
  prisma: PrismaService,
  tenantId: string,
  branchId: string,
): Promise<string[]> {
  const grouped = await prisma.stockLedger.groupBy({
    by: ["productId"],
    where: { tenantId, branchId },
    _sum: { qtyDelta: true },
  });
  const withStock = grouped.filter((g) => (g._sum.qtyDelta ?? 0) > 0);
  if (withStock.length === 0) return [];

  const qtyMap = new Map(
    withStock.map((g) => [g.productId, g._sum.qtyDelta ?? 0]),
  );
  const products = await prisma.product.findMany({
    where: {
      tenantId,
      id: { in: withStock.map((g) => g.productId) },
      reorderLevel: { gt: 0 },
    },
    select: { id: true, reorderLevel: true },
  });

  const ids: string[] = [];
  for (const p of products) {
    const qty = qtyMap.get(p.id) ?? 0;
    if (qty > 0 && qty <= p.reorderLevel) {
      ids.push(p.id);
    }
  }
  return ids;
}

function resolveStatusFilter(
  statusValues: string[],
  statusParam?: string,
): Prisma.ProductWhereInput {
  if (statusValues.length === 1) {
    if (statusValues[0] === "inactive") return { isActive: false };
    if (statusValues[0] === "active") return { isActive: true };
    return {};
  }
  if (statusParam === "inactive") return { isActive: false };
  if (statusParam === "active") return { isActive: true };
  return {};
}

function resolveRangeStatusFilter(
  rangeStatusValues: string[],
): Prisma.ProductWhereInput {
  if (rangeStatusValues.length !== 1) return {};
  const value = rangeStatusValues[0].toUpperCase();
  if (value === "RANGED") return { rangeStatus: "RANGED" };
  if (value === "REFERENCE") return { rangeStatus: "REFERENCE" };
  return {};
}

function resolveControlledFilter(
  controlledValues: string[],
  isControlledParam?: string,
): Prisma.ProductWhereInput {
  if (controlledValues.length === 1 && controlledValues[0] === "true") {
    return { isControlled: true };
  }
  if (controlledValues.length === 1 && controlledValues[0] === "false") {
    return { isControlled: false };
  }
  if (isControlledParam === "true") return { isControlled: true };
  if (isControlledParam === "false") return { isControlled: false };
  return {};
}

/** Controlled products should also have this flag set (enforced on write). */
function resolveRequiresPrescriptionFilter(
  requiresPrescription?: boolean,
): Prisma.ProductWhereInput {
  if (!requiresPrescription) return {};
  return { requiresPrescription: true };
}

export async function buildProductWhere(
  prisma: PrismaService,
  tenantId: string,
  branchId: string | undefined,
  query: ProductFilterQuery,
  exclude?: FacetExclude,
): Promise<ProductWhereResult> {
  const dosageForms = parseCsv(query.dosageForm);
  const brandNames = parseCsv(query.brandName);
  const schedules = parseCsv(query.schedule);
  const statusValues = parseCsv(query.status);
  const rangeStatusValues = parseCsv(query.rangeStatus);
  const controlledValues = parseCsv(query.isControlled);
  const categoryIds = parseCsv(query.categoryId);
  const tagIds = parseCsv(query.tagId);

  let lowStockIds: string[] | undefined;
  if (query.lowStock) {
    if (!branchId) {
      return EMPTY_WHERE(tenantId);
    }
    lowStockIds = await lowStockProductIds(prisma, tenantId, branchId);
    if (lowStockIds.length === 0) {
      return EMPTY_WHERE(tenantId);
    }
  }

  const commercialCategoryIdsRaw = parseCsv(query.commercialCategoryId);
  const commercialCategoryIds = commercialCategoryIdsRaw.length
    ? await expandCommercialCategoryIds(
        prisma,
        tenantId,
        commercialCategoryIdsRaw,
      )
    : [];
  if (commercialCategoryIdsRaw.length && commercialCategoryIds.length === 0) {
    return EMPTY_WHERE(tenantId);
  }

  const and: Prisma.ProductWhereInput[] = [
    ...(commercialCategoryIds.length
      ? [{ categoryMaps: { some: { tenantId, categoryId: { in: commercialCategoryIds } } } }]
      : []),
    ...searchWords(query.q).map((word) => searchWordWhere(tenantId, word)),
    ...(query.view ? [await productViewWhere(prisma, tenantId, branchId, query.view)] : []),
  ];

  const where: Prisma.ProductWhereInput = {
    tenantId,
    // A reference row absorbed into a shop's own product via an NMRA link is no longer a
    // separate thing to find — it stays in the database (a later register refresh still has
    // somewhere to land), but every listing that shares this filter hides it. Harmless on a
    // RANGED product: nothing ever points a `nmraReferenceId` at one.
    claimedBy: null,
    ...(exclude !== "status"
      ? resolveStatusFilter(statusValues, query.status)
      : {}),
    ...(exclude !== "rangeStatus"
      ? resolveRangeStatusFilter(rangeStatusValues)
      : {}),
    ...(exclude !== "dosageForm"
      ? dosageForms.length === 1
        ? { dosageForm: dosageForms[0] }
        : dosageForms.length > 1
          ? { dosageForm: { in: dosageForms } }
          : {}
      : {}),
    ...(exclude !== "brandName"
      ? brandNames.length === 1
        ? { brandName: brandNames[0] }
        : brandNames.length > 1
          ? { brandName: { in: brandNames } }
          : {}
      : {}),
    ...(exclude !== "schedule"
      ? schedules.length === 1
        ? { schedule: schedules[0] }
        : schedules.length > 1
          ? { schedule: { in: schedules } }
          : {}
      : {}),
    ...(exclude !== "isControlled"
      ? resolveControlledFilter(controlledValues, query.isControlled)
      : {}),
    ...(exclude !== "requiresPrescription"
      ? resolveRequiresPrescriptionFilter(query.requiresPrescription)
      : {}),
    ...(lowStockIds ? { id: { in: lowStockIds } } : {}),
    ...(query.importId ? { importId: query.importId } : {}),
    ...(categoryIds.length === 1
      ? { categoryMaps: { some: { tenantId, categoryId: categoryIds[0] } } }
      : categoryIds.length > 1
        ? {
            categoryMaps: {
              some: { tenantId, categoryId: { in: categoryIds } },
            },
          }
        : {}),
    ...(tagIds.length === 1
      ? { tagMaps: { some: { tenantId, tagId: tagIds[0] } } }
      : tagIds.length > 1
        ? { tagMaps: { some: { tenantId, tagId: { in: tagIds } } } }
        : {}),
    ...(and.length ? { AND: and } : {}),
  };

  return { where, isEmpty: false };
}
