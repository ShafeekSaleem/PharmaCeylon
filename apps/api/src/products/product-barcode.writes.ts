import { BadRequestException, ConflictException } from "@nestjs/common";
import { Prisma, type ProductBarcodeSource } from "@prisma/client";
import { BARCODE_MAX_LENGTH, barcodeVariants, normalizeBarcode } from "./barcode.util";

/** Every write to `product_barcode` and its mirror, `Product.barcode`, on the caller's transaction. */

export const BARCODE_OWNER_SELECT = {
  id: true, name: true, strength: true, brandName: true, rangeStatus: true, isActive: true,
} as const;

export type BarcodeOwner = { id: string; name: string; rangeStatus: string; isActive: boolean };

/** The answer when a code is taken. `owner` lets the page name the product and offer to move it. */
export function barcodeTaken(code: string, owner: BarcodeOwner): ConflictException {
  return new ConflictException({
    code: "BARCODE_TAKEN",
    message: `${code} is already the barcode of ${owner.name}. Check the pack in your hand, or move the barcode here.`,
    barcode: code,
    owner: { id: owner.id, name: owner.name, isActive: owner.isActive },
  });
}

/**
 * Set the one barcode an older form or file knows about. The code it replaces is removed, as
 * that field always did; other codes stay. Throws `BARCODE_TAKEN` when another product has it.
 */
export async function setMainBarcode(
  tx: Prisma.TransactionClient, tenantId: string, productId: string, raw: string | null | undefined,
  opts: { userId?: string; source?: ProductBarcodeSource; claimShown?: boolean } = {},
) {
  const code = normalizeBarcode(raw);
  const current = await tx.productBarcode.findFirst({ where: { tenantId, productId, isPrimary: true } });
  // The same code in its other UPC/EAN spelling is the same row: nothing to replace.
  if (code && current && barcodeVariants(current.code).includes(code)) return mirrorMain(tx, tenantId, productId);
  if (code && !opts.claimShown) {
    // An unsettled clash: the product shows a code another one owns, and the form sends it back
    // unchanged. Saving the rest of the form must not ask for the code.
    const product = await tx.product.findFirst({
      where: { id: productId, tenantId }, select: { barcode: true, rangeStatus: true },
    });
    const shown = normalizeBarcode(product?.barcode);
    if (shown && barcodeVariants(shown).includes(code)) {
      const owner = await tx.productBarcode.findFirst({
        where: { tenantId, code: { in: barcodeVariants(code) } },
        select: { productId: true, product: { select: { rangeStatus: true } } },
      });
      // A register row doesn't keep a code from a product the shop sells: that one is claimed below.
      const yields = owner?.product.rangeStatus === "REFERENCE" && product?.rangeStatus !== "REFERENCE";
      if (owner && owner.productId !== productId && !yields) return;
    }
  }
  if (code) {
    await claimBarcode(tx, tenantId, productId, code, { userId: opts.userId, source: opts.source, isPrimary: true });
  }
  if (current) await tx.productBarcode.deleteMany({ where: { id: current.id, tenantId, productId } });
  // Emptying the box also lets go of a code the product only shows.
  if (!code) await tx.product.updateMany({ where: { id: productId, tenantId }, data: { barcode: null } });
  await mirrorMain(tx, tenantId, productId);
}

/**
 * Give a product a code. Needs the caller's transaction. Naming a code the product already has
 * keeps its quantity and label unless new ones are given, so a box never turns into a unit.
 */
export async function claimBarcode(
  tx: Prisma.TransactionClient, tenantId: string, productId: string, raw: string,
  opts: {
    quantity?: number; label?: string | null; isPrimary?: boolean; moveHere?: boolean;
    userId?: string; source?: ProductBarcodeSource;
  } = {},
): Promise<{ code: string; quantity: number; movedFrom: BarcodeOwner | null }> {
  const code = normalizeBarcode(raw);
  if (!code) throw new BadRequestException("Scan or type a barcode");
  if (code.length > BARCODE_MAX_LENGTH) throw new BadRequestException("That barcode is too long");

  const taken = await tx.productBarcode.findFirst({
    where: { tenantId, code: { in: barcodeVariants(code) } },
    include: { product: { select: BARCODE_OWNER_SELECT } },
  });
  const mine = taken?.productId === productId ? taken : null;
  const quantity = opts.quantity ?? mine?.quantity ?? 1;
  if (opts.isPrimary && quantity !== 1) {
    throw new BadRequestException(mine && opts.quantity === undefined
      ? `${code} is this product's barcode for ${quantity} units. The main barcode is the one on a single unit.`
      : "The main barcode is the one on a single unit");
  }
  let movedFrom: BarcodeOwner | null = null;
  if (taken && taken.productId !== productId) {
    if (taken.product.rangeStatus !== "REFERENCE" && !opts.moveHere) throw barcodeTaken(code, taken.product);
    await tx.productBarcode.deleteMany({ where: { id: taken.id, tenantId } });
    // A register row keeps showing the code it was registered with; a shop product doesn't.
    if (taken.product.rangeStatus !== "REFERENCE") {
      await mirrorMain(tx, tenantId, taken.productId);
      movedFrom = taken.product;
    }
  }

  const main = await tx.productBarcode.findFirst({
    where: { tenantId, productId, isPrimary: true }, select: { id: true },
  });
  // The first single-unit code is the main one without being asked.
  const isPrimary = quantity === 1 && (opts.isPrimary ?? (mine?.isPrimary || !main));
  if (isPrimary && main && main.id !== mine?.id) await clearMain(tx, tenantId, productId);
  const data = { quantity, isPrimary, label: opts.label === undefined ? mine?.label ?? null : opts.label?.trim() || null };
  if (mine) {
    await tx.productBarcode.updateMany({ where: { id: mine.id, tenantId, productId }, data });
  } else {
    // Two people scanning one code at once: the second insert changes nothing and is answered
    // like any other taken code, without aborting the caller's transaction.
    const inserted = await tx.productBarcode.createMany({
      data: [{ tenantId, productId, code, ...data, source: opts.source ?? "entered", createdBy: opts.userId ?? null }],
      skipDuplicates: true,
    });
    if (inserted.count === 0) {
      const owner = await tx.productBarcode.findFirst({
        where: { tenantId, code }, include: { product: { select: BARCODE_OWNER_SELECT } },
      });
      if (owner) throw barcodeTaken(code, owner.product);
      throw new ConflictException("Someone else just used that barcode. Scan it again.");
    }
  }
  await mirrorMain(tx, tenantId, productId);
  return { code, quantity, movedFrom };
}

export async function clearMain(tx: Prisma.TransactionClient, tenantId: string, productId: string) {
  await tx.productBarcode.updateMany({
    where: { tenantId, productId, isPrimary: true }, data: { isPrimary: false },
  });
}

/**
 * Copies the main code onto the product, promoting another single-unit code if it was lost. A
 * product with none keeps showing a code another product owns, so the clash stays listed.
 */
export async function mirrorMain(tx: Prisma.TransactionClient, tenantId: string, productId: string) {
  const next = await tx.productBarcode.findFirst({
    where: { tenantId, productId, quantity: 1 },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
  });
  if (next && !next.isPrimary) {
    await tx.productBarcode.updateMany({ where: { id: next.id, tenantId, productId }, data: { isPrimary: true } });
  }
  if (!next) {
    const product = await tx.product.findFirst({ where: { id: productId, tenantId }, select: { barcode: true } });
    const clash = product?.barcode && await tx.productBarcode.findFirst({
      where: { tenantId, code: { in: barcodeVariants(product.barcode) }, productId: { not: productId } }, select: { id: true },
    });
    if (clash) return;
  }
  await tx.product.updateMany({ where: { id: productId, tenantId }, data: { barcode: next?.code ?? null } });
}

/**
 * Bulk files (the register, seeds) write `product.barcode` in one statement; this gives each
 * product in `productIds` its code if nobody has it, in either the UPC or the EAN spelling.
 */
export async function claimImportedBarcodes(
  tx: Prisma.TransactionClient, tenantId: string, productIds: readonly string[],
): Promise<void> {
  if (productIds.length === 0) return;
  const products = await tx.product.findMany({
    where: { tenantId, id: { in: [...productIds] }, barcode: { not: null } },
    select: { id: true, barcode: true, barcodes: { where: { isPrimary: true }, select: { id: true, code: true } } },
  });
  const held = await tx.productBarcode.findMany({
    where: { tenantId, code: { in: products.flatMap((p) => barcodeVariants(p.barcode)) } },
    select: { code: true, productId: true, quantity: true },
  });
  const ownerOf = new Map(held.flatMap((row) => barcodeVariants(row.code).map((code) => [code, row.productId] as const)));
  // A box code can't be the main one: the product keeps its single-unit code and shows that.
  const boxes = new Set(held.filter((row) => row.quantity > 1).map((row) => row.productId));
  const stale = products.flatMap((p) => {
    const spellings = barcodeVariants(p.barcode);
    const owner = spellings.map((code) => ownerOf.get(code)).find(Boolean);
    // Someone else's code can't become this product's main one, so the old one stays.
    if (owner && (owner !== p.id || boxes.has(p.id))) return [];
    return p.barcodes.filter((b) => !spellings.includes(b.code)).map((b) => b.id);
  });
  if (stale.length) {
    // The file's code becomes the main one; the code it replaces keeps scanning.
    await tx.productBarcode.updateMany({ where: { tenantId, id: { in: stale } }, data: { isPrimary: false } });
  }
  const taken = new Set(ownerOf.keys());
  const rows = products.flatMap((p) => {
    const code = normalizeBarcode(p.barcode);
    if (!code || taken.has(code)) return [];
    for (const spelling of barcodeVariants(code)) taken.add(spelling);
    return code.length <= BARCODE_MAX_LENGTH
      ? [{ tenantId, productId: p.id, code, quantity: 1, isPrimary: true, source: "import" as const }]
      : [];
  });
  if (rows.length) await tx.productBarcode.createMany({ data: rows, skipDuplicates: true });
  // A code the product already had as an extra one is main now that the file names it.
  await tx.$executeRaw`
    UPDATE product_barcode b SET is_primary = true
    FROM product p
    WHERE p.id = b.product_id AND p.tenant_id = b.tenant_id AND b.tenant_id = ${tenantId}::uuid
      AND p.id = ANY(${[...productIds]}::uuid[]) AND b.quantity = 1 AND NOT b.is_primary
      AND ltrim(b.code, '0') = ltrim(regexp_replace(p.barcode, '\\s', '', 'g'), '0')
      AND b.code = ANY(${products.flatMap((p) => barcodeVariants(p.barcode))}::text[])
      AND NOT EXISTS (SELECT 1 FROM product_barcode m WHERE m.tenant_id = b.tenant_id AND m.product_id = b.product_id AND m.is_primary)`;
  for (const p of products) {
    if (boxes.has(p.id) && ownerOf.get(normalizeBarcode(p.barcode)!) === p.id) await mirrorMain(tx, tenantId, p.id);
  }
}
