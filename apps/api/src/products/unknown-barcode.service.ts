import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { AuditService } from "../audit/audit.service";
import { PrismaService } from "../prisma/prisma.service";
import { BARCODE_MAX_LENGTH, barcodeVariants, normalizeBarcode } from "./barcode.util";
import { BARCODE_OWNER_SELECT } from "./product-barcode.writes";

type UnknownRow = {
  id: string; code: string; scans: number; firstScannedAt: Date; lastScannedAt: Date;
  branchName: string | null; scannedBy: string | null; registerId: string | null; registerName: string | null;
};

/** Nobody has ignored it, and no product sold here has the code since. */
const openFor = (tenantId: string) => Prisma.sql`
  u.tenant_id = ${tenantId}::uuid AND u.ignored_at IS NULL AND NOT EXISTS (
    SELECT 1 FROM product_barcode b JOIN product p ON p.id = b.product_id AND p.tenant_id = b.tenant_id
    WHERE b.tenant_id = u.tenant_id AND p.range_status = 'RANGED'
      AND b.code IN (u.code, '0' || u.code, REGEXP_REPLACE(u.code, '^0', '')))`;

export async function openUnknownBarcodes(prisma: PrismaService, tenantId: string): Promise<number> {
  const [row] = await prisma.$queryRaw<Array<{ open: number }>>`
    SELECT COUNT(*)::int AS open FROM unknown_barcode u WHERE ${openFor(tenantId)}`;
  return row?.open ?? 0;
}

/**
 * Codes a counter scanned that no product sold here has (PD1 #559). The seller carries on; the code
 * waits on the catalog's Work queue for someone to add the product or put the code on one. A row
 * is open only while no product has the code, so nothing has to close it.
 */
@Injectable()
export class UnknownBarcodeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Records the scan, or says which product has the code when one does. */
  async report(tenantId: string, branchId: string, userId: string, raw: string) {
    const code = normalizeBarcode(raw);
    // Something typed by hand isn't a pack's barcode, and would fill the list with half words.
    if (!code || code.length > BARCODE_MAX_LENGTH || !/^\d{6,18}$/.test(code)) {
      throw new BadRequestException("That isn't a barcode");
    }
    const variants = barcodeVariants(code);
    const owner = await this.prisma.productBarcode.findFirst({
      where: { tenantId, code: { in: variants }, product: { rangeStatus: "RANGED" } },
      select: { product: { select: BARCODE_OWNER_SELECT } },
    });
    if (owner) {
      return { recorded: false, product: { name: owner.product.name, isActive: owner.product.isActive } };
    }
    const seen = { lastBranchId: branchId, lastScannedBy: userId, lastScannedAt: new Date() };
    const again = await this.prisma.unknownBarcode.updateMany({
      where: { tenantId, code: { in: variants } }, data: { ...seen, scans: { increment: 1 } },
    });
    if (again.count === 0) {
      await this.prisma.unknownBarcode.upsert({
        where: { tenantId_code: { tenantId, code } },
        create: { tenantId, code, ...seen },
        update: { ...seen, scans: { increment: 1 } },
      });
    }
    return { recorded: true, product: null };
  }

  async list(tenantId: string) {
    const rows = await this.prisma.$queryRaw<UnknownRow[]>`
      SELECT u.id, u.code, u.scans, u.first_scanned_at AS "firstScannedAt", u.last_scanned_at AS "lastScannedAt",
             br.name AS "branchName", a.full_name AS "scannedBy", r.id AS "registerId", r.name AS "registerName"
      FROM unknown_barcode u
      LEFT JOIN branch br ON br.id = u.last_branch_id AND br.tenant_id = u.tenant_id
      LEFT JOIN app_user a ON a.id = u.last_scanned_by AND a.tenant_id = u.tenant_id
      LEFT JOIN LATERAL (
        SELECT p.id, p.name FROM product_barcode b JOIN product p ON p.id = b.product_id AND p.tenant_id = b.tenant_id
        WHERE b.tenant_id = u.tenant_id AND b.code IN (u.code, '0' || u.code, REGEXP_REPLACE(u.code, '^0', ''))
        LIMIT 1
      ) r ON true
      WHERE ${openFor(tenantId)}
      ORDER BY u.scans DESC, u.last_scanned_at DESC, u.id
      LIMIT 200`;
    return {
      items: rows.map(({ firstScannedAt, lastScannedAt, registerId, registerName, ...row }) => ({
        ...row,
        firstScannedAt: firstScannedAt.toISOString(),
        lastScannedAt: lastScannedAt.toISOString(),
        register: registerId && registerName ? { id: registerId, name: registerName } : null,
      })),
    };
  }

  /** Not something the pharmacy sells. It stays off the list however often it is scanned again. */
  async ignore(tenantId: string, userId: string, id: string) {
    const row = await this.prisma.unknownBarcode.findFirst({ where: { id, tenantId }, select: { code: true } });
    if (!row) throw new NotFoundException("Barcode not found");
    await this.prisma.$transaction(async (tx) => {
      const done = await tx.unknownBarcode.updateMany({
        where: { id, tenantId, ignoredAt: null }, data: { ignoredAt: new Date(), ignoredBy: userId },
      });
      if (done.count === 0) return;
      await this.audit.log({
        tenantId, actorUserId: userId, eventName: "product.unknown_barcode_ignored", entityName: "unknown_barcode",
        entityId: id, payload: { code: row.code },
      }, tx);
    });
    return { ok: true };
  }
}
