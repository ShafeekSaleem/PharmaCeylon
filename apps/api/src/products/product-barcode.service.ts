import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { AuditService } from "../audit/audit.service";
import { assertOneScopedMutation } from "../common/scoped-mutation.util";
import { PrismaService } from "../prisma/prisma.service";
import { barcodeVariants, normalizeBarcode } from "./barcode.util";
import { BARCODE_OWNER_SELECT, claimBarcode, clearMain, mirrorMain } from "./product-barcode.writes";
import type { AddProductBarcodeDto, UpdateProductBarcodeDto } from "./dto/product-barcode.dto";

/**
 * The codes that scan as a product (PD1 #559). One code belongs to one product per tenant, so a
 * scan can never add the wrong item. `Product.barcode` mirrors the main code for older readers;
 * writes go through `product-barcode.writes.ts`.
 *
 * A register row (`REFERENCE`) never blocks a shop product: nobody sells it, so the code moves.
 */
@Injectable()
export class ProductBarcodeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** The product a scan stands for, and how many units. Shop products first, then the register. */
  async lookup(tenantId: string, raw: string) {
    const code = normalizeBarcode(raw);
    if (!code) throw new BadRequestException("Scan or type a barcode");
    const row = await this.prisma.productBarcode.findFirst({
      where: { tenantId, code: { in: barcodeVariants(code) } },
      select: { code: true, quantity: true, label: true, isPrimary: true, product: { select: BARCODE_OWNER_SELECT } },
    });
    return {
      code,
      match: row
        ? { code: row.code, quantity: row.quantity, label: row.label, isPrimary: row.isPrimary, product: row.product }
        : null,
    };
  }

  async add(tenantId: string, userId: string, productId: string, dto: AddProductBarcodeDto) {
    await this.prisma.$transaction(async (tx) => {
      const product = await this.lockProduct(tx, tenantId, productId);
      const result = await claimBarcode(tx, tenantId, productId, dto.code, {
        quantity: dto.quantity,
        label: dto.label,
        isPrimary: dto.isPrimary,
        moveHere: dto.moveHere === true,
        userId,
      });
      await this.audit.log({
        tenantId, actorUserId: userId, eventName: "product.barcode_added", entityName: "product", entityId: productId,
        payload: {
          code: result.code, quantity: result.quantity, name: product.name,
          ...(result.movedFrom ? { movedFrom: result.movedFrom.name, movedFromId: result.movedFrom.id } : {}),
        },
      }, tx);
      if (result.movedFrom) {
        await this.audit.log({
          tenantId, actorUserId: userId, eventName: "product.barcode_removed", entityName: "product",
          entityId: result.movedFrom.id, payload: { code: result.code, movedTo: product.name, movedToId: productId },
        }, tx);
      }
    });
    return this.list(tenantId, productId);
  }

  async update(tenantId: string, userId: string, productId: string, barcodeId: string, dto: UpdateProductBarcodeDto) {
    await this.prisma.$transaction(async (tx) => {
      await this.lockProduct(tx, tenantId, productId);
      const row = await tx.productBarcode.findFirst({ where: { id: barcodeId, tenantId, productId } });
      if (!row) throw new NotFoundException("Barcode not found");
      const quantity = dto.quantity ?? row.quantity;
      const isPrimary = quantity === 1 && (dto.isPrimary ?? row.isPrimary);
      if (dto.isPrimary && quantity !== 1) {
        throw new BadRequestException("The main barcode is the one on a single unit");
      }
      if (isPrimary && !row.isPrimary) await clearMain(tx, tenantId, productId);
      const changed = await tx.productBarcode.updateMany({
        where: { id: barcodeId, tenantId, productId },
        data: {
          quantity, isPrimary,
          ...(dto.label !== undefined ? { label: dto.label?.trim() || null } : {}),
        },
      });
      assertOneScopedMutation(changed, "Barcode");
      await mirrorMain(tx, tenantId, productId);
      await this.audit.log({
        tenantId, actorUserId: userId, eventName: "product.barcode_changed", entityName: "product", entityId: productId,
        payload: { code: row.code, quantity, isPrimary },
      }, tx);
    });
    return this.list(tenantId, productId);
  }

  async remove(tenantId: string, userId: string, productId: string, barcodeId: string) {
    await this.prisma.$transaction(async (tx) => {
      await this.lockProduct(tx, tenantId, productId);
      const row = await tx.productBarcode.findFirst({ where: { id: barcodeId, tenantId, productId } });
      if (!row) throw new NotFoundException("Barcode not found");
      const gone = await tx.productBarcode.deleteMany({ where: { id: barcodeId, tenantId, productId } });
      assertOneScopedMutation(gone, "Barcode");
      await mirrorMain(tx, tenantId, productId);
      await this.audit.log({
        tenantId, actorUserId: userId, eventName: "product.barcode_removed", entityName: "product", entityId: productId,
        payload: { code: row.code, quantity: row.quantity },
      }, tx);
    });
    return this.list(tenantId, productId);
  }

  /** Main code first, then the order they were added. */
  async list(tenantId: string, productId: string) {
    return this.prisma.productBarcode.findMany({
      where: { tenantId, productId },
      orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
      select: { id: true, code: true, quantity: true, label: true, isPrimary: true, source: true, createdAt: true },
    });
  }

  /**
   * Products showing a code that belongs to another product: the clashes that existed before one
   * code meant one product. The counter sells the owner; each row is one to settle.
   */
  async clashes(tenantId: string) {
    return this.prisma.$queryRaw<Array<{
      code: string; productId: string; productName: string; ownerId: string; ownerName: string;
    }>>`
      SELECT b.code, p.id AS "productId", p.name AS "productName", o.id AS "ownerId", o.name AS "ownerName"
      FROM product p
      CROSS JOIN LATERAL (SELECT regexp_replace(p.barcode, '\\s', '', 'g') AS code) shown
      JOIN product_barcode b ON b.tenant_id = p.tenant_id AND b.product_id <> p.id AND b.code IN (
        shown.code,
        CASE WHEN shown.code ~ '^[0-9]{12}$' THEN '0' || shown.code END,
        CASE WHEN shown.code ~ '^0[0-9]{12}$' THEN substr(shown.code, 2) END)
      JOIN product o ON o.id = b.product_id AND o.tenant_id = b.tenant_id
      WHERE p.tenant_id = ${tenantId}::uuid AND p.range_status = 'RANGED'
      ORDER BY p.name
      LIMIT 500`;
  }

  private async lockProduct(tx: Prisma.TransactionClient, tenantId: string, productId: string) {
    await tx.$queryRaw`SELECT id FROM product WHERE id = ${productId}::uuid AND tenant_id = ${tenantId}::uuid FOR NO KEY UPDATE`;
    const product = await tx.product.findFirst({ where: { id: productId, tenantId }, select: BARCODE_OWNER_SELECT });
    if (!product) throw new NotFoundException("Product not found");
    return product;
  }
}
