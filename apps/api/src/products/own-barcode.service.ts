import { BadRequestException, ConflictException, HttpException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { AuditService } from "../audit/audit.service";
import { PrismaService } from "../prisma/prisma.service";
import { barcodeVariants, ownCode, ownCodeSerial } from "./barcode.util";
import { claimBarcode } from "./product-barcode.writes";
import { effectivePrice } from "./product-price.util";

/** Codes already used by an old system are stepped over; this many in a row means something is wrong. */
const MAX_STEPS = 1000;
/** Matches nothing: without a branch there is no branch price and no shelf. */
const NO_BRANCH = "00000000-0000-0000-0000-000000000000";

/**
 * Barcodes the pharmacy makes for packs that carry none, and what goes on their labels (PD1 #559).
 * Codes start with 20, which GS1 keeps for use inside a business, so they never match a maker's.
 */
@Injectable()
export class OwnBarcodeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Gives each product without a barcode one. A product that has a code for one unit keeps it. */
  async make(tenantId: string, userId: string, productIds: readonly string[]) {
    const codes: Array<{ productId: string; code: string; made: boolean }> = [];
    // Each product on its own, so one that can't have a code doesn't lose the others theirs.
    const skipped: Array<{ productId: string; message: string }> = [];
    for (const productId of [...new Set(productIds)]) {
      try {
        codes.push(await this.prisma.$transaction((tx) => this.makeOne(tx, tenantId, userId, productId)));
      } catch (error) {
        if (!(error instanceof HttpException) || error.getStatus() >= 500) throw error;
        skipped.push({ productId, message: error.message });
      }
    }
    return { codes, skipped };
  }

  private async makeOne(tx: Prisma.TransactionClient, tenantId: string, userId: string, productId: string) {
    await tx.$queryRaw`SELECT id FROM product WHERE id = ${productId}::uuid AND tenant_id = ${tenantId}::uuid FOR NO KEY UPDATE`;
    const product = await tx.product.findFirst({
      where: { id: productId, tenantId },
      select: { name: true, rangeStatus: true, barcode: true, barcodes: { where: { isPrimary: true }, select: { code: true } } },
    });
    if (!product) throw new NotFoundException("Product not found");
    if (product.rangeStatus !== "RANGED") {
      throw new BadRequestException(`Add ${product.name} to your products before making it a barcode`);
    }
    const has = product.barcodes[0];
    if (has) return { productId, code: has.code, made: false };
    // The pack carries a code that sells another product. A label beside it wouldn't stop that scan,
    // and giving this product a code of its own would take the clash off the list unsettled.
    const clash = product.barcode && await tx.productBarcode.findFirst({
      where: { tenantId, code: { in: barcodeVariants(product.barcode) }, productId: { not: productId } },
      select: { product: { select: { name: true, rangeStatus: true } } },
    });
    if (clash && clash.product.rangeStatus === "RANGED") {
      throw new ConflictException(
        `${product.name} shows a barcode that belongs to ${clash.product.name}. Scan the right one, or clear it in Edit, before making one`,
      );
    }

    for (let step = 0; step < MAX_STEPS; step += 1) {
      // The counter row is locked until this commits, so two people never get the same code.
      const { ownBarcodeSerial } = await tx.tenantSettings.upsert({
        where: { tenantId },
        create: { tenantId, ownBarcodeSerial: 1 },
        update: { ownBarcodeSerial: { increment: 1 } },
        select: { ownBarcodeSerial: true },
      });
      const code = ownCode(ownBarcodeSerial);
      if (await tx.productBarcode.findFirst({ where: { tenantId, code }, select: { id: true } })) continue;
      await claimBarcode(tx, tenantId, productId, code, { quantity: 1, isPrimary: true, userId, source: "made" });
      await this.audit.log({
        tenantId, actorUserId: userId, eventName: "product.barcode_added", entityName: "product", entityId: productId,
        payload: { code, quantity: 1, name: product.name, made: true },
      }, tx);
      return { productId, code, made: true };
    }
    throw new BadRequestException("Couldn't find a free code to make. Try again.");
  }

  /** What a label can say about each product, at this branch. Keeps the order asked for. */
  async labels(tenantId: string, branchId: string | undefined, productIds: readonly string[]) {
    const ids = [...new Set(productIds)];
    const [tenant, products, own, held] = await Promise.all([
      this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { displayName: true, legalName: true } }),
      this.prisma.product.findMany({
        where: { tenantId, id: { in: ids }, rangeStatus: "RANGED" },
        select: {
          id: true, name: true, strength: true, unit: true, genericName: true, manufacturer: true, brandName: true,
          sellingPrice: true, barcodes: { where: { isPrimary: true }, select: { code: true } },
          categoryMaps: {
            where: { dimension: "COMMERCIAL", isPrimary: true }, take: 1, select: { category: { select: { name: true } } },
          },
        },
      }),
      this.prisma.productBranchPrice.findMany({
        where: { tenantId, branchId: branchId ?? NO_BRANCH, productId: { in: ids } },
        select: { productId: true, sellingPrice: true },
      }),
      this.prisma.batch.findMany({
        where: { tenantId, branchId: branchId ?? NO_BRANCH, productId: { in: ids }, stock: { onHandQty: { gt: 0 } } },
        orderBy: [{ expiryDate: "asc" }, { id: "asc" }],
        select: { productId: true, expiryDate: true, sellingPrice: true, stock: { select: { onHandQty: true } } },
      }),
    ]);
    const byId = new Map(products.map((product) => [product.id, product]));
    return {
      pharmacyName: tenant.displayName || tenant.legalName,
      items: ids.flatMap((id) => {
        const product = byId.get(id);
        if (!product) return [];
        const batches = held.filter((batch) => batch.productId === id);
        const code = product.barcodes[0]?.code ?? null;
        // Counters charge the batch's price, so that is what its pack should say.
        const shelf = [...new Set(batches.map((batch) => batch.sellingPrice.toFixed(2)))];
        const expiries = [...new Set(batches.map((batch) => batch.expiryDate.toISOString().slice(0, 10)))];
        return [{
          id,
          name: product.name,
          unit: product.unit,
          about: product.categoryMaps[0]?.category.name ?? product.genericName ?? product.manufacturer ?? product.brandName,
          price: shelf.length === 1 && Number(shelf[0]) > 0
            ? shelf[0]!
            : effectivePrice(product.sellingPrice, own.find((row) => row.productId === id)?.sellingPrice)?.toFixed(2) ?? null,
          barcode: code,
          ownCode: code !== null && ownCodeSerial(code) !== null,
          qtyOnHand: branchId ? batches.reduce((sum, batch) => sum + (batch.stock?.onHandQty ?? 0), 0) : null,
          /** Only when every unit on the shelf expires together: a label can't say two dates. */
          expiryDate: expiries.length === 1 ? expiries[0]! : null,
        }];
      }),
    };
  }

  /** Products still without a code, most in stock first: the packs most often in someone's hand. */
  async queue(tenantId: string, branchId: string | undefined, take: number) {
    const rows = await this.prisma.$queryRaw<Array<{ id: string; qty: number; total: number }>>`
      SELECT p.id, COALESCE(SUM(s.on_hand_qty), 0)::int AS qty, (COUNT(*) OVER ())::int AS total
      FROM product p
      LEFT JOIN batch_stock s ON s.tenant_id = p.tenant_id AND s.product_id = p.id
        AND (${branchId ?? null}::uuid IS NULL OR s.branch_id = ${branchId ?? null}::uuid)
      WHERE p.tenant_id = ${tenantId}::uuid AND p.range_status = 'RANGED'
        AND NOT EXISTS (SELECT 1 FROM product_barcode b WHERE b.tenant_id = p.tenant_id AND b.product_id = p.id)
      GROUP BY p.id, p.name
      ORDER BY p.is_active DESC, qty DESC, p.name, p.id
      LIMIT ${take}`;
    const products = await this.prisma.product.findMany({
      where: { tenantId, id: { in: rows.map((row) => row.id) } },
      select: {
        id: true, name: true, unit: true, unitsPerPack: true, packLabel: true, genericName: true, manufacturer: true,
        brandName: true, sellingPrice: true,
        branchPrices: { where: { tenantId, branchId: branchId ?? NO_BRANCH }, select: { sellingPrice: true } },
      },
    });
    const byId = new Map(products.map((product) => [product.id, product]));
    return {
      total: rows[0]?.total ?? 0,
      items: rows.flatMap((row) => {
        const product = byId.get(row.id);
        if (!product) return [];
        const { branchPrices, sellingPrice, ...rest } = product;
        return [{
          ...rest, barcodes: [], qtyOnHand: row.qty,
          price: effectivePrice(sellingPrice, branchPrices[0]?.sellingPrice)?.toFixed(2) ?? null,
        }];
      }),
    };
  }
}
