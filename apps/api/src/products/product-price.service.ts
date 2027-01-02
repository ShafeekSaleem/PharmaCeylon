import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { AuditService } from "../audit/audit.service";
import { PrismaService } from "../prisma/prisma.service";
import type { SetProductPricesDto } from "./dto/product-price.dto";
import { assertWithinMaximum, batchPrice, effectivePrice, marginPercent, type PriceSource } from "./product-price.util";

const money = (value: Prisma.Decimal | null | undefined) => value?.toFixed(2) ?? null;
const same = (a: Prisma.Decimal | null, b: Prisma.Decimal | null) => (a && b ? a.equals(b) : a === b);

/**
 * The selling price of a product (PD1 #559): one price for every branch, a branch's own price
 * where it has one, and the NMRA maximum above which nothing may be sold.
 *
 * Counters, offline snapshots and reports read the price on each batch, so a change is carried to
 * the batches here, in the same transaction. This is the only code that reprices existing batches
 * from the product; a delivery prices the batches it creates.
 */
@Injectable()
export class ProductPriceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async get(tenantId: string, productId: string, opts: { canViewCost?: boolean } = {}) {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, tenantId },
      select: { id: true, unit: true, sellingPrice: true, maxRetailPrice: true },
    });
    if (!product) throw new NotFoundException("Product not found");
    const [branches, own, batches, changes] = await Promise.all([
      this.prisma.branch.findMany({
        where: { tenantId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true },
      }),
      this.prisma.productBranchPrice.findMany({ where: { tenantId, productId } }),
      this.prisma.batch.findMany({
        where: { tenantId, productId },
        orderBy: { receivedAt: "desc" },
        select: {
          branchId: true, sellingPrice: true, costPrice: true, maxRetailPrice: true,
          stock: { select: { onHandQty: true } },
        },
      }),
      this.prisma.productPriceChange.findMany({
        where: { tenantId, productId, kind: { in: ["selling", "branch"] } },
        orderBy: { createdAt: "desc" }, take: 200,
        select: { branchId: true, createdAt: true, source: true, author: { select: { fullName: true } } },
      }),
    ]);
    const ownByBranch = new Map(own.map((row) => [row.branchId, row.sellingPrice]));
    const setBy = (branchId: string | null) => {
      const row = changes.find((change) => change.branchId === branchId);
      return row ? { at: row.createdAt.toISOString(), by: row.author?.fullName ?? null, source: row.source } : null;
    };
    const costAt = (branchId?: string) =>
      batches.find((b) => (!branchId || b.branchId === branchId) && b.costPrice.greaterThan(0))?.costPrice ?? null;
    const margin = (price: Prisma.Decimal | null, branchId?: string) =>
      opts.canViewCost ? marginPercent(price, costAt(branchId) ?? costAt()) : null;
    return {
      productId,
      unit: product.unit,
      sellingPrice: money(product.sellingPrice),
      maxRetailPrice: money(product.maxRetailPrice),
      marginPercent: margin(product.sellingPrice),
      lastCost: opts.canViewCost ? money(costAt()) : null,
      set: setBy(null),
      branches: branches.map((branch) => {
        const held = batches.filter((b) => b.branchId === branch.id && (b.stock?.onHandQty ?? 0) > 0);
        const price = effectivePrice(product.sellingPrice, ownByBranch.get(branch.id));
        return {
          branchId: branch.id,
          branchName: branch.name,
          ownPrice: money(ownByBranch.get(branch.id)),
          price: money(price),
          marginPercent: margin(price, branch.id),
          set: ownByBranch.has(branch.id) ? setBy(branch.id) : null,
          unitsHeld: held.reduce((sum, b) => sum + (b.stock?.onHandQty ?? 0), 0),
          /** What the stock on the shelf sells at now, when that isn't one price. */
          stockPrices: [...new Set(held.map((b) => b.sellingPrice.toFixed(2)))].sort((a, b) => Number(a) - Number(b)),
        };
      }),
    };
  }

  async history(tenantId: string, productId: string) {
    const rows = await this.prisma.productPriceChange.findMany({
      where: { tenantId, productId },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take: 200,
      include: { branch: { select: { name: true } }, author: { select: { fullName: true } } },
    });
    return rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      branchId: row.branchId,
      branchName: row.branch?.name ?? null,
      oldPrice: money(row.oldPrice),
      newPrice: money(row.newPrice),
      appliedToStock: row.appliedToStock,
      batchesChanged: row.batchesChanged,
      source: row.source,
      changedBy: row.author?.fullName ?? null,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async set(
    tenantId: string, userId: string, productId: string, dto: SetProductPricesDto,
    opts: { canViewCost?: boolean } = {},
  ) {
    await this.prisma.$transaction((tx) => this.apply(tx, tenantId, userId, productId, dto, "manual"));
    return this.get(tenantId, productId, opts);
  }

  /** One product's price change on the caller's transaction. Returns whether anything changed. */
  async apply(
    tx: Prisma.TransactionClient, tenantId: string, userId: string, productId: string,
    dto: SetProductPricesDto, source: PriceSource,
    /** The price the person was looking at. Given, a price someone else has since set isn't undone. */
    priceWas?: number | null,
  ): Promise<boolean> {
    await tx.$queryRaw`SELECT id FROM product WHERE id = ${productId}::uuid AND tenant_id = ${tenantId}::uuid FOR NO KEY UPDATE`;
    const product = await tx.product.findFirst({
      where: { id: productId, tenantId }, select: { name: true, sellingPrice: true, maxRetailPrice: true },
    });
    if (!product) throw new NotFoundException("Product not found");
    // Already at the price asked for: a save sent again because its answer never arrived.
    const there = dto.sellingPrice != null && same(product.sellingPrice, new Prisma.Decimal(dto.sellingPrice));
    if (priceWas !== undefined && !there && !same(product.sellingPrice, priceWas === null ? null : new Prisma.Decimal(priceWas))) {
      throw new ConflictException({
        code: "PRICE_MOVED",
        message: product.sellingPrice
          ? `The price has changed to ${product.sellingPrice.toFixed(2)} since you opened this`
          : "The price has been removed since you opened this",
        price: money(product.sellingPrice),
      });
    }

    const ownRows = await tx.productBranchPrice.findMany({ where: { tenantId, productId } });
    const own = new Map(ownRows.map((row) => [row.branchId, row.sellingPrice]));
    const nextOwn = new Map(own);
    const wanted = dto.branchPrices ?? [];
    if (wanted.length) {
      const ids = [...new Set(wanted.map((row) => row.branchId))];
      if (ids.length !== wanted.length) throw new BadRequestException("Each branch can have only one price");
      const known = await tx.branch.count({ where: { tenantId, id: { in: ids } } });
      if (known !== ids.length) throw new BadRequestException("Branch not found");
    }
    for (const row of wanted) {
      if (row.sellingPrice === null) nextOwn.delete(row.branchId);
      else nextOwn.set(row.branchId, new Prisma.Decimal(row.sellingPrice));
    }
    const shared = dto.sellingPrice !== undefined ? new Prisma.Decimal(dto.sellingPrice) : product.sellingPrice;
    const maximum = dto.maxRetailPrice === undefined
      ? product.maxRetailPrice
      : dto.maxRetailPrice === null ? null : new Prisma.Decimal(dto.maxRetailPrice);
    assertWithinMaximum(shared, maximum, product.name);
    for (const price of nextOwn.values()) assertWithinMaximum(price, maximum, product.name);

    const sharedChanged = !same(shared, product.sellingPrice);
    const maximumChanged = !same(maximum, product.maxRetailPrice);
    const branchChanges = wanted
      .map((row) => ({ branchId: row.branchId, from: own.get(row.branchId) ?? null, to: nextOwn.get(row.branchId) ?? null }))
      .filter((row) => !same(row.from, row.to));
    const toStock = dto.applyTo !== "deliveries";
    // "All stock" also brings batches at an older price into line when the price itself stays.
    const levelling = toStock && dto.applyTo === "stock" && dto.sellingPrice !== undefined && !sharedChanged;
    if (!sharedChanged && !maximumChanged && branchChanges.length === 0 && !levelling) return false;

    if (sharedChanged || maximumChanged) {
      await tx.product.updateMany({
        where: { id: productId, tenantId }, data: { sellingPrice: shared, maxRetailPrice: maximum },
      });
    }
    for (const row of branchChanges) {
      if (row.to) {
        await tx.productBranchPrice.upsert({
          where: { tenantId_productId_branchId: { tenantId, productId, branchId: row.branchId } },
          create: { tenantId, productId, branchId: row.branchId, sellingPrice: row.to, updatedBy: userId },
          update: { sellingPrice: row.to, updatedBy: userId },
        });
      } else {
        await tx.productBranchPrice.deleteMany({ where: { tenantId, productId, branchId: row.branchId } });
      }
    }

    // Same order as a sale locks them, so the two can't wait on each other.
    await tx.$queryRaw`SELECT id FROM batch WHERE tenant_id = ${tenantId}::uuid AND product_id = ${productId}::uuid ORDER BY id FOR NO KEY UPDATE`;
    const batches = await tx.batch.findMany({
      where: { tenantId, productId },
      select: { id: true, branchId: true, sellingPrice: true, maxRetailPrice: true },
    });
    // A first maximum describes the stock on the shelf; a revision leaves older batches at theirs,
    // also when the maximum was cleared in between.
    const allStock = dto.maximumAppliesTo === "stock";
    const maximumToStock = maximumChanged
      && (dto.maximumAppliesTo ? allStock : product.maxRetailPrice === null);
    let maximumBatches = 0;
    if (maximumToStock) {
      for (const batch of batches) if (allStock || batch.maxRetailPrice === null) batch.maxRetailPrice = maximum;
      maximumBatches = (await tx.batch.updateMany({
        where: { tenantId, productId, ...(allStock ? {} : { maxRetailPrice: null }) }, data: { maxRetailPrice: maximum },
      })).count;
    }

    const movedBranches = new Set(branchChanges.map((row) => row.branchId));
    const moved = new Map<string | null, number>();
    const byPrice = new Map<string, string[]>();
    for (const batch of batches) {
      const price = effectivePrice(shared, nextOwn.get(batch.branchId));
      if (!price) continue;
      const follows = movedBranches.has(batch.branchId) || ((sharedChanged || levelling) && !nextOwn.has(batch.branchId));
      const over = maximumToStock && batch.maxRetailPrice !== null && batch.sellingPrice.greaterThan(batch.maxRetailPrice);
      if (!(toStock && follows) && !over) continue;
      const next = batchPrice(toStock && follows ? price : batch.sellingPrice, batch.maxRetailPrice);
      if (next.equals(batch.sellingPrice)) continue;
      const key = next.toFixed(2);
      byPrice.set(key, [...(byPrice.get(key) ?? []), batch.id]);
      const reason = movedBranches.has(batch.branchId) ? batch.branchId : null;
      moved.set(reason, (moved.get(reason) ?? 0) + 1);
    }
    for (const [price, ids] of byPrice) {
      await tx.batch.updateMany({ where: { tenantId, productId, id: { in: ids } }, data: { sellingPrice: price } });
    }

    const base = { tenantId, productId, changedBy: userId, source };
    const rows: Prisma.ProductPriceChangeCreateManyInput[] = [];
    if (maximumChanged) {
      rows.push({
        ...base, kind: "maximum", oldPrice: product.maxRetailPrice, newPrice: maximum,
        appliedToStock: maximumToStock && maximumBatches > 0, batchesChanged: maximumBatches,
      });
    }
    if (sharedChanged || (levelling && (moved.get(null) ?? 0) > 0)) {
      rows.push({
        ...base, kind: "selling", oldPrice: product.sellingPrice, newPrice: shared,
        appliedToStock: toStock, batchesChanged: moved.get(null) ?? 0,
      });
    }
    for (const row of branchChanges) {
      rows.push({
        ...base, kind: "branch", branchId: row.branchId, oldPrice: row.from, newPrice: row.to,
        appliedToStock: toStock, batchesChanged: moved.get(row.branchId) ?? 0,
      });
    }
    if (rows.length === 0) return false;
    await tx.productPriceChange.createMany({ data: rows });
    await this.audit.log({
      tenantId, actorUserId: userId, eventName: "product.price_changed", entityName: "product", entityId: productId,
      payload: {
        source,
        changes: rows.map((row) => ({
          kind: row.kind, branchId: row.branchId ?? null,
          from: money(row.oldPrice as Prisma.Decimal | null), to: money(row.newPrice as Prisma.Decimal | null),
          appliedToStock: row.appliedToStock ?? true, batchesChanged: row.batchesChanged ?? 0,
        })),
      },
    }, tx);
    return true;
  }
}
