import { BadRequestException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { PrismaService } from "../prisma/prisma.service";

type Money = Prisma.Decimal;

/** Why a price moved, as kept in the price history. */
export type PriceSource = "manual" | "quick_edit" | "percent" | "delivery" | "import" | "stock";

/** What a branch charges: its own price, or the one for every branch. Null: not priced yet. */
export function effectivePrice(shared: Money | null, own: Money | null | undefined): Money | null {
  return own ?? shared;
}

/**
 * The price one batch takes when the product's price changes. A batch that arrived under a lower
 * NMRA maximum stops at it: a revised maximum covers only stock imported after the revision.
 */
export function batchPrice(price: Money, batchMaximum: Money | null): Money {
  return batchMaximum && price.greaterThan(batchMaximum) ? batchMaximum : price;
}

/** Selling above the NMRA maximum is refused everywhere a price is typed. */
export function assertWithinMaximum(price: Money | null, maximum: Money | null, what: string): void {
  if (!price || !maximum || !price.greaterThan(maximum)) return;
  throw new BadRequestException({
    code: "PRICE_OVER_MAXIMUM",
    message: `${what} can't sell for LKR ${price.toFixed(2)}. Its NMRA maximum is LKR ${maximum.toFixed(2)}.`,
    maximum: maximum.toFixed(2),
  });
}

/** Percent of the selling price left after cost, or null when either is unknown. */
export function marginPercent(price: Money | null, cost: Money | null): number | null {
  if (!price || !cost || price.lessThanOrEqualTo(0) || cost.lessThanOrEqualTo(0)) return null;
  return price.sub(cost).div(price).mul(100).toDecimalPlaces(0).toNumber();
}

/**
 * What new stock of each product sells for at a branch when nobody types a price: the branch's
 * own price or the shared one, never above the NMRA maximum new stock arrives under. Products
 * without a price are left out.
 */
export async function startingPrices(
  db: Prisma.TransactionClient, tenantId: string, branchId: string, productIds: readonly string[],
): Promise<Map<string, Money>> {
  if (productIds.length === 0) return new Map();
  const products = await db.product.findMany({
    where: { tenantId, id: { in: [...productIds] } },
    select: {
      id: true, sellingPrice: true, maxRetailPrice: true,
      branchPrices: { where: { tenantId, branchId }, select: { sellingPrice: true } },
    },
  });
  return new Map(products.flatMap((p) => {
    const price = effectivePrice(p.sellingPrice, p.branchPrices[0]?.sellingPrice);
    return price ? [[p.id, batchPrice(price, p.maxRetailPrice)] as const] : [];
  }));
}

/**
 * Stock arrived with a price on it (a delivery, opening stock, an import). A product nobody has
 * priced takes the first one; a priced product keeps its own, and only the batch differs. A price
 * above the product's NMRA maximum is never stored: those products are returned. Call on the
 * transaction that creates the batches.
 */
export async function priceFromArrival(
  tx: Prisma.TransactionClient,
  ctx: { tenantId: string; userId: string; source: PriceSource },
  arrivals: ReadonlyArray<{ productId: string; sellingPrice: Money }>,
): Promise<Array<{ productId: string; maximum: Money }>> {
  const overMaximum: Array<{ productId: string; maximum: Money }> = [];
  const first = new Map<string, Money>();
  for (const a of arrivals) if (a.sellingPrice.greaterThan(0) && !first.has(a.productId)) first.set(a.productId, a.sellingPrice);
  for (const [productId, price] of [...first].sort(([a], [b]) => a.localeCompare(b))) {
    const set = await tx.product.updateMany({
      where: {
        id: productId, tenantId: ctx.tenantId, sellingPrice: null,
        OR: [{ maxRetailPrice: null }, { maxRetailPrice: { gte: price } }],
      },
      data: { sellingPrice: price },
    });
    if (set.count === 0) {
      const unpriced = await tx.product.findFirst({
        where: { id: productId, tenantId: ctx.tenantId, sellingPrice: null }, select: { maxRetailPrice: true },
      });
      if (unpriced?.maxRetailPrice) overMaximum.push({ productId, maximum: unpriced.maxRetailPrice });
      continue;
    }
    await tx.productPriceChange.create({
      data: {
        tenantId: ctx.tenantId, productId, kind: "selling", oldPrice: null, newPrice: price,
        appliedToStock: false, source: ctx.source, changedBy: ctx.userId,
      },
    });
  }
  return overMaximum;
}

/** The NMRA maximum to stamp on a new batch, after refusing a price above it. */
export async function maximumForArrival(
  tx: Prisma.TransactionClient, tenantId: string, productId: string, sellingPrice: Money,
): Promise<Money | null> {
  const product = await tx.product.findFirst({
    where: { id: productId, tenantId }, select: { name: true, maxRetailPrice: true },
  });
  const maximum = product?.maxRetailPrice ?? null;
  assertWithinMaximum(sellingPrice, maximum, product?.name ?? "This product");
  return maximum;
}

/**
 * What the Products list shows for a page of rows: the price here, and the prices the stock on
 * the shelf sells at when they aren't all that one.
 */
export async function listPrices(
  prisma: PrismaService, tenantId: string, branchId: string | undefined,
  rows: readonly { id: string }[],
) {
  const ids = rows.map((row) => row.id);
  const [own, held] = branchId && ids.length
    ? await Promise.all([
        prisma.productBranchPrice.findMany({
          where: { tenantId, branchId, productId: { in: ids } }, select: { productId: true, sellingPrice: true },
        }),
        prisma.batch.findMany({
          where: { tenantId, branchId, productId: { in: ids }, stock: { onHandQty: { gt: 0 } } },
          select: { productId: true, sellingPrice: true },
        }),
      ])
    : [[], []];
  const ownPrice = new Map(own.map((row) => [row.productId, row.sellingPrice]));
  return (row: { id: string; sellingPrice: Prisma.Decimal | null }) => ({
    price: effectivePrice(row.sellingPrice, ownPrice.get(row.id))?.toFixed(2) ?? null,
    stockPrices: [...new Set(held.filter((b) => b.productId === row.id).map((b) => b.sellingPrice.toFixed(2)))]
      .sort((a, b) => Number(a) - Number(b)),
  });
}
