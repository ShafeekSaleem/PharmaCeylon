import { randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { AuditService } from "../../src/audit/audit.service";
import { InventoryService } from "../../src/inventory/inventory.service";
import { StockService } from "../../src/inventory/stock/stock.service";
import { ProductBarcodeService } from "../../src/products/product-barcode.service";
import { claimBarcode, claimImportedBarcodes } from "../../src/products/product-barcode.writes";
import { ProductPriceService } from "../../src/products/product-price.service";
import { priceFromArrival, startingPrices } from "../../src/products/product-price.util";
import { ProductsService } from "../../src/products/products.service";
import { createPrisma, createStockedBatch, createTenant, type TenantFixture } from "./fixtures";

/** PD1 #559: one owner per barcode, and a product price that reaches the batches counters read. */
const prisma: PrismaClient = createPrisma();
const audit = new AuditService(prisma as never);
const barcodes = new ProductBarcodeService(prisma as never, audit);
const prices = new ProductPriceService(prisma as never, audit);
const meta = { syncProductCategories: async () => undefined, syncProductTags: async () => undefined };
const products = new ProductsService(prisma as never, audit, meta as never, prices);
const stock = new StockService();
let fx: TenantFixture;
let n = 0;
/** A 13-digit code no other test uses. */
const code = () => String(4_790_000_000_000 + ++n);
const create = (over: Record<string, unknown> = {}) =>
  products.create(fx.tenantId, fx.ownerId, { name: `Item ${randomUUID().slice(0, 6)}`, ...over } as never);
const batchPrices = async (productId: string, branchId?: string) =>
  (await prisma.batch.findMany({ where: { productId, branchId }, orderBy: { batchNo: "asc" } })).map((b) => b.sellingPrice.toFixed(2));
async function batch(productId: string, price: number, over: { branchId?: string; maximum?: number; batchNo?: string } = {}) {
  const id = await createStockedBatch(prisma, stock, { ...fx, productId }, { qty: 5, branchId: over.branchId });
  await prisma.batch.update({
    where: { id },
    data: { sellingPrice: price, costPrice: 50, maxRetailPrice: over.maximum, ...(over.batchNo ? { batchNo: over.batchNo } : {}) },
  });
  return id;
}

beforeAll(async () => {
  fx = await createTenant(prisma, "pd1");
});
afterAll(() => prisma.$disconnect());

describe("barcodes", () => {
  it("refuses a code another product has, names the owner, and saves nothing", async () => {
    const taken = code();
    const owner = await create({ name: "Amoxil 500 mg capsules", barcode: taken });
    const before = await prisma.product.count({ where: { tenantId: fx.tenantId } });
    await expect(create({ barcode: ` ${taken} ` })).rejects.toMatchObject({
      response: { code: "BARCODE_TAKEN", owner: { id: owner.id, name: "Amoxil 500 mg capsules" } },
    });
    expect(await prisma.product.count({ where: { tenantId: fx.tenantId } })).toBe(before);
    const other = await create();
    await expect(products.update(fx.tenantId, fx.ownerId, other.id, { barcode: taken })).rejects.toMatchObject({
      response: { code: "BARCODE_TAKEN" },
    });
  });

  it("reads a 12-digit UPC and its 13-digit EAN as one code", async () => {
    await create({ barcode: "712345678904" });
    await expect(create({ barcode: "0712345678904" })).rejects.toMatchObject({ response: { code: "BARCODE_TAKEN" } });
    expect((await barcodes.lookup(fx.tenantId, "0712345678904")).match?.code).toBe("712345678904");
  });

  it("keeps several codes with quantities, one of them main", async () => {
    const [strip, box, old] = [code(), code(), code()];
    const product = await create({ barcode: strip, extraBarcodes: [{ code: box, quantity: 10, label: "Box" }] });
    expect(product.barcodes.map((b) => [b.code, b.quantity, b.isPrimary])).toEqual([[strip, 1, true], [box, 10, false]]);
    expect((await barcodes.lookup(fx.tenantId, box)).match).toMatchObject({ quantity: 10, product: { id: product.id } });
    const withOld = await barcodes.add(fx.tenantId, fx.ownerId, product.id, { code: old });
    const oldRow = withOld.find((b) => b.code === old)!;
    expect(oldRow.isPrimary).toBe(false);
    await barcodes.update(fx.tenantId, fx.ownerId, product.id, oldRow.id, { isPrimary: true });
    expect((await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).barcode).toBe(old);
    // Removing the main one promotes the other single-unit code, never the box.
    const left = await barcodes.remove(fx.tenantId, fx.ownerId, product.id, oldRow.id);
    expect(left.map((b) => [b.code, b.isPrimary])).toEqual([[strip, true], [box, false]]);
    await expect(
      barcodes.update(fx.tenantId, fx.ownerId, product.id, left[1]!.id, { isPrimary: true }),
    ).rejects.toThrow("The main barcode is the one on a single unit");
  });

  it("moves a code only when told to, and the old owner stops showing it", async () => {
    const moved = code();
    const from = await create({ barcode: moved });
    const to = await create();
    await expect(barcodes.add(fx.tenantId, fx.ownerId, to.id, { code: moved })).rejects.toMatchObject({ response: { code: "BARCODE_TAKEN" } });
    await barcodes.add(fx.tenantId, fx.ownerId, to.id, { code: moved, moveHere: true });
    expect((await prisma.product.findUniqueOrThrow({ where: { id: from.id } })).barcode).toBeNull();
    expect((await prisma.product.findUniqueOrThrow({ where: { id: to.id } })).barcode).toBe(moved);
  });

  it("takes a code from a register row without asking, because nobody sells it", async () => {
    const shared = code();
    const register = await prisma.product.create({
      data: { tenantId: fx.tenantId, sku: randomUUID(), name: "Register row", barcode: shared, rangeStatus: "REFERENCE" },
    });
    await claimImportedBarcodes(prisma, fx.tenantId, [register.id]);
    const sold = await create({ barcode: shared });
    expect((await barcodes.lookup(fx.tenantId, shared)).match?.product.id).toBe(sold.id);
  });

  it("gives one of two people scanning the same new code the code, and tells the other who has it", async () => {
    const [a, b] = [await create(), await create()];
    const raced = code();
    const results = await Promise.allSettled([a, b].map((p) => barcodes.add(fx.tenantId, fx.ownerId, p.id, { code: raced })));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.find((r) => r.status === "rejected")).toMatchObject({ reason: { response: { code: "BARCODE_TAKEN" } } });
  });

  it("lists a clash from before codes were unique, and another tenant's code is its own", async () => {
    const shared = code();
    const owner = await create({ barcode: shared });
    const clash = await prisma.product.create({
      data: { tenantId: fx.tenantId, sku: randomUUID(), name: "Older duplicate", barcode: shared },
    });
    expect(await barcodes.clashes(fx.tenantId)).toEqual([
      { code: shared, productId: clash.id, productName: "Older duplicate", ownerId: owner.id, ownerName: owner.name },
    ]);
    const elsewhere = await createTenant(prisma, "pd1b");
    await barcodes.add(elsewhere.tenantId, elsewhere.ownerId, elsewhere.productId, { code: shared });
    expect((await barcodes.lookup(elsewhere.tenantId, shared)).match?.product.id).toBe(elsewhere.productId);
  });
});

describe("barcode review findings", () => {
  it("saves a product whose shown code belongs to another product, without claiming it", async () => {
    const shared = code();
    const owner = await create({ barcode: shared });
    const clash = await prisma.product.create({
      data: { tenantId: fx.tenantId, sku: randomUUID(), name: "Clashing", barcode: shared },
    });
    const saved = await products.update(fx.tenantId, fx.ownerId, clash.id, { name: "Clashing, renamed", barcode: shared });
    expect(saved.name).toBe("Clashing, renamed");
    expect((await barcodes.lookup(fx.tenantId, shared)).match?.product.id).toBe(owner.id);
    // Once the owner lets go of the code, saving the form gives it to the product that shows it.
    await products.update(fx.tenantId, fx.ownerId, owner.id, { barcode: null } as never);
    await products.update(fx.tenantId, fx.ownerId, clash.id, { barcode: shared });
    expect((await barcodes.lookup(fx.tenantId, shared)).match?.product.id).toBe(clash.id);
  });

  it("keeps a box a box when its code is claimed again", async () => {
    const [strip, box] = [code(), code()];
    const product = await create({ barcode: strip, extraBarcodes: [{ code: box, quantity: 10, label: "Box" }] });
    await barcodes.add(fx.tenantId, fx.ownerId, product.id, { code: box });
    await claimBarcode(prisma, fx.tenantId, product.id, box, { source: "import" });
    await expect(products.update(fx.tenantId, fx.ownerId, product.id, { barcode: box })).rejects.toThrow("for 10 units");
    await expect(claimBarcode(prisma, fx.tenantId, product.id, box, { isPrimary: true })).rejects.toThrow("for 10 units");
    expect((await barcodes.list(fx.tenantId, product.id)).map((b) => [b.code, b.quantity, b.label, b.isPrimary]))
      .toEqual([[strip, 1, null, true], [box, 10, "Box", false]]);
  });

  it("keeps the barcode when it is saved in its other UPC/EAN spelling", async () => {
    const upc = `6${String(Date.now()).slice(-11)}`;
    const product = await create({ barcode: upc });
    const saved = await products.update(fx.tenantId, fx.ownerId, product.id, { barcode: `0${upc}` });
    expect(saved.barcodes.map((b) => [b.code, b.isPrimary])).toEqual([[upc, true]]);
    // A register import wrote the other spelling, and a rename sends it back.
    await prisma.product.update({ where: { id: product.id }, data: { barcode: `0${upc}` } });
    const renamed = await products.update(fx.tenantId, fx.ownerId, product.id, { name: "Renamed", barcode: `0${upc}` });
    expect(renamed).toMatchObject({ name: "Renamed", barcode: upc });
    expect((await barcodes.lookup(fx.tenantId, `0${upc}`)).match?.product.id).toBe(product.id);
  });

  it("takes a shown code back from a register row, and a box code leaves a clash listed", async () => {
    const shared = code();
    const shown = () => prisma.product.create({
      data: { tenantId: fx.tenantId, sku: randomUUID(), name: "Shop product", barcode: shared },
    });
    const register = await prisma.product.create({
      data: { tenantId: fx.tenantId, sku: randomUUID(), name: "Register row", barcode: shared, rangeStatus: "REFERENCE" },
    });
    await claimImportedBarcodes(prisma, fx.tenantId, [register.id]);
    const [first, second] = [await shown(), await shown()];
    await products.update(fx.tenantId, fx.ownerId, first.id, { barcode: shared });
    expect((await barcodes.lookup(fx.tenantId, shared)).match?.product.id).toBe(first.id);
    await barcodes.add(fx.tenantId, fx.ownerId, second.id, { code: code(), quantity: 10 });
    expect((await barcodes.clashes(fx.tenantId)).map((c) => c.productId)).toContain(second.id);
    // Emptying the box settles it.
    await products.update(fx.tenantId, fx.ownerId, second.id, { barcode: "" });
    expect((await barcodes.clashes(fx.tenantId)).map((c) => c.productId)).not.toContain(second.id);
  });

  it("keeps the single-unit code main when a file names the box", async () => {
    const [strip, box] = [code(), code()];
    const product = await create({ barcode: strip, extraBarcodes: [{ code: box, quantity: 10 }] });
    await prisma.product.update({ where: { id: product.id }, data: { barcode: box } });
    await claimImportedBarcodes(prisma, fx.tenantId, [product.id]);
    expect((await barcodes.list(fx.tenantId, product.id)).map((b) => [b.code, b.isPrimary])).toEqual([[strip, true], [box, false]]);
    expect((await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).barcode).toBe(strip);
  });

  it("gives an imported code to one product, in either spelling, and lists the other as a clash", async () => {
    const upc = `7${String(Date.now()).slice(-11)}`;
    const owner = await create({ barcode: upc });
    const row = await prisma.product.create({
      data: { tenantId: fx.tenantId, sku: randomUUID(), name: "Same pack, EAN", barcode: `0${upc}` },
    });
    await claimImportedBarcodes(prisma, fx.tenantId, [row.id]);
    expect(await prisma.productBarcode.count({ where: { productId: row.id } })).toBe(0);
    expect((await barcodes.clashes(fx.tenantId)).find((c) => c.productId === row.id)?.ownerId).toBe(owner.id);
  });
});

describe("price review findings", () => {
  it("starts new stock at the branch's own price, else the product's, never above its maximum", async () => {
    const product = await create({ sellingPrice: 100, maxRetailPrice: 200 });
    const start = async (branchId: string) =>
      (await startingPrices(prisma, fx.tenantId, branchId, [product.id])).get(product.id)?.toFixed(2);
    await prices.set(fx.tenantId, fx.ownerId, product.id, {
      sellingPrice: 150, branchPrices: [{ branchId: fx.otherBranchId, sellingPrice: 120 }], applyTo: "deliveries",
    });
    expect([await start(fx.mainBranchId), await start(fx.otherBranchId)]).toEqual(["150.00", "120.00"]);
    await prisma.product.update({ where: { id: product.id }, data: { maxRetailPrice: 110 } });
    expect(await start(fx.mainBranchId)).toBe("110.00");
  });

  it("never stores an arrival's price above the maximum, and says so", async () => {
    const product = await create({ maxRetailPrice: 100 });
    const over = await priceFromArrival(prisma, { tenantId: fx.tenantId, userId: fx.ownerId, source: "import" }, [
      { productId: product.id, sellingPrice: new Prisma.Decimal(250) },
    ]);
    expect(over.map((row) => [row.productId, row.maximum.toFixed(2)])).toEqual([[product.id, "100.00"]]);
    expect((await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).sellingPrice).toBeNull();
  });

  it("leaves an older batch's maximum alone when the maximum is cleared and set again", async () => {
    const product = await create({ sellingPrice: 80, maxRetailPrice: 100 });
    const old = await batch(product.id, 80, { maximum: 100 });
    const unmarked = await batch(product.id, 80);
    const set = (maxRetailPrice: number | null) => prices.set(fx.tenantId, fx.ownerId, product.id, { maxRetailPrice });
    await set(null);
    await set(130);
    const maximum = async (id: string) => (await prisma.batch.findUniqueOrThrow({ where: { id } })).maxRetailPrice?.toFixed(2);
    expect([await maximum(old), await maximum(unmarked)]).toEqual(["100.00", "130.00"]);
  });
});

describe("codes made for new products", () => {
  it("makes the next SKU when none is typed, also for two saves at once", async () => {
    const made = await Promise.all([create(), create({ sku: "  " }), create()]);
    const skus = made.map((p) => p.sku);
    expect(new Set(skus).size).toBe(3);
    for (const sku of skus) expect(sku).toMatch(/^ITM-\d{5}$/);
    await expect(create({ sku: skus[0] })).rejects.toThrow(`The code ${skus[0]} is already used by another product`);
  });
});

describe("prices", () => {
  it("carries a new price to all stock, except at a branch with its own price", async () => {
    const product = await create({ sellingPrice: 100 });
    await batch(product.id, 90);
    await batch(product.id, 100);
    await batch(product.id, 100, { branchId: fx.otherBranchId });
    await prices.set(fx.tenantId, fx.ownerId, product.id, { branchPrices: [{ branchId: fx.otherBranchId, sellingPrice: 130 }] });
    expect(await batchPrices(product.id, fx.otherBranchId)).toEqual(["130.00"]);
    expect((await batchPrices(product.id, fx.mainBranchId)).sort()).toEqual(["100.00", "90.00"]);

    const view = await prices.set(fx.tenantId, fx.ownerId, product.id, { sellingPrice: 120 }, { canViewCost: true });
    expect(await batchPrices(product.id, fx.mainBranchId)).toEqual(["120.00", "120.00"]);
    expect(await batchPrices(product.id, fx.otherBranchId)).toEqual(["130.00"]);
    expect(view).toMatchObject({ sellingPrice: "120.00", marginPercent: 58, set: { source: "manual" } });
    expect(view.branches.find((b) => b.branchId === fx.otherBranchId)).toMatchObject({ ownPrice: "130.00", price: "130.00", unitsHeld: 5 });

    // Giving the own price up brings that branch's stock back to the shared one.
    await prices.set(fx.tenantId, fx.ownerId, product.id, { branchPrices: [{ branchId: fx.otherBranchId, sellingPrice: null }] });
    expect(await batchPrices(product.id, fx.otherBranchId)).toEqual(["120.00"]);
    const history = await prices.history(fx.tenantId, product.id);
    expect(history.map((h) => [h.kind, h.oldPrice, h.newPrice, h.batchesChanged])).toEqual([
      ["branch", "130.00", null, 1],
      ["selling", "100.00", "120.00", 2],
      ["branch", null, "130.00", 1],
      ["selling", null, "100.00", 0],
    ]);
  });

  it("leaves the shelf alone for new deliveries only", async () => {
    const product = await create({ sellingPrice: 100 });
    await batch(product.id, 100);
    const view = await prices.set(fx.tenantId, fx.ownerId, product.id, { sellingPrice: 150, applyTo: "deliveries" });
    expect(await batchPrices(product.id)).toEqual(["100.00"]);
    expect(view.branches.find((b) => b.branchId === fx.mainBranchId)).toMatchObject({ price: "150.00", stockPrices: ["100.00"] });
    // Saying "all stock" afterwards levels it, though the price itself is unchanged.
    await prices.set(fx.tenantId, fx.ownerId, product.id, { sellingPrice: 150, applyTo: "stock" });
    expect(await batchPrices(product.id)).toEqual(["150.00"]);
  });

  it("refuses a price over the NMRA maximum and keeps older batches under theirs", async () => {
    const product = await create({ sellingPrice: 100 });
    await batch(product.id, 100, { batchNo: "A-OLD" });
    await prices.set(fx.tenantId, fx.ownerId, product.id, { maxRetailPrice: 110 });
    await expect(prices.set(fx.tenantId, fx.ownerId, product.id, { sellingPrice: 111 })).rejects.toMatchObject({
      response: { code: "PRICE_OVER_MAXIMUM", maximum: "110.00" },
    });
    await expect(
      prices.set(fx.tenantId, fx.ownerId, product.id, { branchPrices: [{ branchId: fx.otherBranchId, sellingPrice: 111 }] }),
    ).rejects.toMatchObject({ response: { code: "PRICE_OVER_MAXIMUM" } });

    // The revision covers later deliveries: the old batch stops at the maximum it arrived under.
    await prices.set(fx.tenantId, fx.ownerId, product.id, { maxRetailPrice: 140 });
    await batch(product.id, 100, { batchNo: "B-NEW", maximum: 140 });
    await prices.set(fx.tenantId, fx.ownerId, product.id, { sellingPrice: 130 });
    expect(await batchPrices(product.id)).toEqual(["110.00", "130.00"]);
    // A mistyped maximum can be corrected for the stock held too.
    await prices.set(fx.tenantId, fx.ownerId, product.id, { maxRetailPrice: 135, sellingPrice: 130, applyTo: "stock", maximumAppliesTo: "stock" });
    expect(await batchPrices(product.id)).toEqual(["130.00", "130.00"]);
  });

  it("takes the first price stock arrives with, and keeps the one it has after that", async () => {
    const product = await create();
    const ctx = { tenantId: fx.tenantId, userId: fx.clerkId, source: "delivery" as const };
    const arrive = (price: number) =>
      prisma.$transaction((tx) => priceFromArrival(tx, ctx, [{ productId: product.id, sellingPrice: new Prisma.Decimal(price) }]));
    await arrive(0);
    expect((await prices.get(fx.tenantId, product.id)).sellingPrice).toBeNull();
    await arrive(75);
    await arrive(80);
    expect((await prices.get(fx.tenantId, product.id)).sellingPrice).toBe("75.00");
    expect(await prices.history(fx.tenantId, product.id)).toHaveLength(1);
  });

  it("stamps opening stock with the maximum, refuses it above, and sets a missing price", async () => {
    const product = await create({ maxRetailPrice: 200 });
    const inventory = Object.create(InventoryService.prototype) as InventoryService;
    Object.assign(inventory, { prisma, audit, stock, clock: async () => ({ today: new Date("2026-01-01"), timeZone: "Asia/Colombo" }) });
    const post = (sellingPrice: number, batchNo: string) =>
      inventory.adjustment(fx.tenantId, fx.mainBranchId, { userId: fx.ownerId, has: () => true } as never, {
        kind: "opening", productId: product.id, qty: 4,
        newBatch: { batchNo, expiryDate: "2030-01-31", costPrice: 90, sellingPrice },
      });
    await expect(post(201, "OVER")).rejects.toMatchObject({ response: { code: "PRICE_OVER_MAXIMUM" } });
    await post(180, "OK");
    const held = await prisma.batch.findFirstOrThrow({ where: { productId: product.id } });
    expect([held.batchNo, held.maxRetailPrice?.toFixed(2)]).toEqual(["OK", "200.00"]);
    expect((await prices.get(fx.tenantId, product.id)).sellingPrice).toBe("180.00");
  });

  it("withholds margin and cost without costs.view, and refuses another tenant's branch", async () => {
    const product = await create({ sellingPrice: 100 });
    await batch(product.id, 100);
    expect(await prices.get(fx.tenantId, product.id)).toMatchObject({ marginPercent: null, lastCost: null });
    const elsewhere = await createTenant(prisma, "pd1c");
    await expect(
      prices.set(fx.tenantId, fx.ownerId, product.id, { branchPrices: [{ branchId: elsewhere.mainBranchId, sellingPrice: 5 }] }),
    ).rejects.toThrow("Branch not found");
    await expect(prices.get(elsewhere.tenantId, product.id)).rejects.toThrow("Product not found");
  });
});
