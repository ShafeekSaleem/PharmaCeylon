import { randomUUID } from "node:crypto";
import { type PrismaClient } from "@prisma/client";
import { plainToInstance } from "class-transformer";
import { validateSync } from "class-validator";
import { AuditService } from "../../src/audit/audit.service";
import { CategoryTaxonomyService } from "../../src/catalog/category-taxonomy.service";
import { StockService } from "../../src/inventory/stock/stock.service";
import { AddReferenceDto } from "../../src/products/dto/reference-add.dto";
import { ProductInsightsService } from "../../src/products/product-insights.service";
import { ProductMetaService } from "../../src/products/product-meta.service";
import { ProductPriceService } from "../../src/products/product-price.service";
import { ProductsService } from "../../src/products/products.service";
import { createPrisma, createStockedBatch, createTenant, type TenantFixture } from "./fixtures";

/** PD1 #559: what the Products list, panel and Add form read and save. */
const prisma: PrismaClient = createPrisma();
const audit = new AuditService(prisma as never);
const prices = new ProductPriceService(prisma as never, audit);
const meta = new ProductMetaService(prisma as never, new CategoryTaxonomyService(prisma as never));
const products = new ProductsService(prisma as never, audit, meta, prices);
const insights = new ProductInsightsService(prisma as never, new CategoryTaxonomyService(prisma as never));
const stock = new StockService();
let fx: TenantFixture;
let n = 0;
const code = () => String(4_780_000_000_000 + ++n);
const create = (over: Record<string, unknown> = {}) =>
  products.create(fx.tenantId, fx.ownerId, { name: `Item ${randomUUID().slice(0, 6)}`, ...over } as never);
const list = (query: Record<string, unknown>) =>
  products.list(fx.tenantId, fx.mainBranchId, { rangeStatus: "RANGED", take: 200, ...query } as never);
const register = (over: Record<string, unknown> = {}) => {
  const reg = `M${randomUUID().slice(0, 8)}`;
  return prisma.product.create({
    data: {
      tenantId: fx.tenantId, sku: reg, registrationNo: reg, name: "Moxilen 500", genericName: "Amoxicillin capsules",
      strength: "500 mg", source: "NMRA", rangeStatus: "REFERENCE", unit: "Capsule", ...over,
    },
  });
};

beforeAll(async () => {
  fx = await createTenant(prisma, "pd2");
});
afterAll(() => prisma.$disconnect());

it("finds a product when each word is in a different field", async () => {
  const row = await create({ name: "Amoxil capsules", genericName: "Amoxicillin", strength: "500 mg", manufacturer: "GSK" });
  expect((await list({ q: "amoxicillin 500" })).items.map((p) => p.id)).toContain(row.id);
  expect((await list({ q: "gsk amoxil" })).items.map((p) => p.id)).toContain(row.id);
  expect((await list({ q: "amoxicillin 250" })).items.map((p) => p.id)).not.toContain(row.id);
});

it("counts exactly what each quick view lists", async () => {
  await create({ name: "Panadol", genericName: "Paracetamol", barcode: code(), sellingPrice: 65, reorderLevel: 5 });
  const held = await create({ name: "Wipes", sellingPrice: 590 });
  await createStockedBatch(prisma, stock, { ...fx, productId: held.id }, { qty: 5 });
  const off = await create({ name: "Old line" });
  await products.update(fx.tenantId, fx.ownerId, off.id, { isActive: false });
  const summary = await insights.summary(fx.tenantId, fx.mainBranchId);
  const total = async (view?: string) => (await list({ view })).total;
  expect(summary).toMatchObject({
    total: await total(), medicines: await total("medicine"), otherItems: await total("other"),
    lowOrOut: await total("low"), noBarcode: await total("no_barcode"), noPrice: await total("no_price"),
  });
  const low = (await list({ view: "low" })).items.map((p) => p.id);
  expect(low).not.toContain(held.id);
  // A line nobody sells any more isn't something to reorder.
  expect(low).not.toContain(off.id);
});

it("shows the branch's price and the prices the shelf still sells at", async () => {
  const row = await create({ name: "Seroflo", sellingPrice: 2940 });
  for (const price of [2900, 2940]) {
    const id = await createStockedBatch(prisma, stock, { ...fx, productId: row.id }, { qty: 3 });
    await prisma.batch.update({ where: { id }, data: { sellingPrice: price } });
  }
  const shown = (await list({ q: "Seroflo" })).items[0]!;
  expect(shown).toMatchObject({ price: "2940.00", stockPrices: ["2900.00", "2940.00"] });
  await prices.set(fx.tenantId, fx.ownerId, row.id, { branchPrices: [{ branchId: fx.mainBranchId, sellingPrice: 2950 }] });
  expect((await list({ q: "Seroflo" })).items[0]).toMatchObject({ price: "2950.00", stockPrices: ["2950.00"] });
});

it("adds a register medicine with its barcode, price and pack in one step", async () => {
  const reference = await register();
  const body = plainToInstance(AddReferenceDto, {
    barcode: code(), sellingPrice: 455, maxRetailPrice: 520, reorderLevel: 30, unit: "Strip", unitHolds: 10,
    unitsPerPack: 10, packLabel: "Box of 10 strips",
  });
  expect(validateSync(body, { whitelist: true, forbidNonWhitelisted: true })).toEqual([]);
  const added = await products.addReference(fx.tenantId, fx.ownerId, reference.id, body);
  expect(added).toMatchObject({
    rangeStatus: "RANGED", barcode: body.barcode, unit: "Strip", unitHolds: 10, unitsPerPack: 10, reorderLevel: 30,
  });
  expect([added.sellingPrice?.toFixed(2), added.maxRetailPrice?.toFixed(2)]).toEqual(["455.00", "520.00"]);
  await expect(products.addReference(fx.tenantId, fx.ownerId, reference.id, body)).rejects.toThrow("already in your products");
});

it("leaves the register row alone when the barcode is taken or the price is too high", async () => {
  const taken = code();
  await create({ barcode: taken });
  const reference = await register({ barcode: taken });
  await expect(products.addReference(fx.tenantId, fx.ownerId, reference.id, { barcode: taken, acknowledgeWarnings: true } as never))
    .rejects.toMatchObject({ response: { code: "BARCODE_TAKEN" } });
  await expect(products.addReference(fx.tenantId, fx.ownerId, reference.id, { acknowledgeWarnings: true, sellingPrice: 600, maxRetailPrice: 520 } as never))
    .rejects.toMatchObject({ response: { code: "PRICE_OVER_MAXIMUM" } });
  expect((await prisma.product.findUniqueOrThrow({ where: { id: reference.id } })).rangeStatus).toBe("REFERENCE");
});

it("saves an edit's details, prices and barcodes together or not at all", async () => {
  const [old, box, taken] = [code(), code(), code()];
  await create({ barcode: taken });
  const row = await create({ name: "Losartan", barcode: old, sellingPrice: 210, reorderLevel: 10 });
  const oldId = row.barcodes[0]!.id;
  await expect(products.update(fx.tenantId, fx.ownerId, row.id, {
    name: "Changed", prices: { sellingPrice: 228 }, barcodeChanges: { remove: [oldId], add: [{ code: taken }] },
  })).rejects.toMatchObject({ response: { code: "BARCODE_TAKEN" } });
  const same = await products.getById(fx.tenantId, row.id);
  expect([same.name, same.sellingPrice?.toFixed(2), same.barcode]).toEqual(["Losartan", "210.00", old]);
  const saved = await products.update(fx.tenantId, fx.ownerId, row.id, {
    reorderLevel: 40, prices: { sellingPrice: 228 }, barcodeChanges: { add: [{ code: box, quantity: 10 }] },
  });
  expect([saved.reorderLevel, saved.sellingPrice?.toFixed(2)]).toEqual([40, "228.00"]);
  expect(saved.barcodes.map((b) => [b.code, b.quantity])).toEqual([[old, 1], [box, 10]]);
});

it("works out 30-day sales, days of stock left and the next batch to expire", async () => {
  const row = await create({ name: "Metformin", sellingPrice: 95 });
  const batchId = await createStockedBatch(prisma, stock, { ...fx, productId: row.id }, { qty: 60 });
  const sale = (soldAt: Date, qty: number, status: "posted" | "voided" = "posted") =>
    prisma.sale.create({
      data: {
        tenantId: fx.tenantId, branchId: fx.mainBranchId, invoiceNo: `INV-${randomUUID().slice(0, 8)}`, soldBy: fx.ownerId,
        soldAt, status, subtotal: qty * 95, grandTotal: qty * 95,
        items: { create: { tenantId: fx.tenantId, productId: row.id, batchId, qty, unitPrice: 95, lineTotal: qty * 95 } },
      },
    });
  const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);
  await sale(daysAgo(3), 30);
  await sale(daysAgo(4), 99, "voided");
  await sale(daysAgo(45), 500);
  const seen = await insights.product(fx.tenantId, fx.mainBranchId, row.id, { canViewSales: true, canViewSuppliers: true, canViewPurchasing: true });
  expect(seen.sold30Days).toEqual({ units: 30, amount: "2850.00" });
  expect(seen.branches.find((b) => b.branchId === fx.mainBranchId)).toMatchObject({ qty: 60, batchCount: 1, daysLeft: 60, onOrder: 0 });
  const hidden = await insights.product(fx.tenantId, fx.mainBranchId, row.id, { canViewSales: false, canViewSuppliers: false, canViewPurchasing: false });
  expect(hidden.sold30Days).toEqual({ units: 30, amount: null });
});

it("keeps the main category first, and saves nothing when a category or tag is wrong", async () => {
  const [a, b] = await Promise.all(
    ["Skin", "Antibiotics"].map((name) =>
      prisma.productCategory.create({ data: { tenantId: fx.tenantId, name: `${name} ${randomUUID().slice(0, 4)}`, dimension: "COMMERCIAL" } }),
    ),
  );
  const row = await create({ name: "Fusidic", sellingPrice: 300, categoryIds: [a!.id, b!.id] });
  const categories = async () => (await products.getById(fx.tenantId, row.id)).categories.map((c) => c.id);
  expect(await categories()).toEqual([a!.id, b!.id]);
  await products.update(fx.tenantId, fx.ownerId, row.id, { categoryIds: [b!.id, a!.id] } as never);
  expect(await categories()).toEqual([b!.id, a!.id]);

  await expect(
    products.update(fx.tenantId, fx.ownerId, row.id, { name: "Changed", prices: { sellingPrice: 350 }, tagIds: [randomUUID()] } as never),
  ).rejects.toThrow("tags are invalid");
  expect(await products.getById(fx.tenantId, row.id)).toMatchObject({ name: "Fusidic" });
  expect((await prisma.product.findUniqueOrThrow({ where: { id: row.id } })).sellingPrice?.toFixed(2)).toBe("300.00");
  const before = await prisma.product.count({ where: { tenantId: fx.tenantId } });
  await expect(create({ name: "Half", categoryIds: [randomUUID()] })).rejects.toThrow("categories are invalid");
  expect(await prisma.product.count({ where: { tenantId: fx.tenantId } })).toBe(before);
});

it("finds a register medicine by a barcode it already has, and adds it with that code", async () => {
  const held = code();
  const reference = await register({ barcode: held, barcodes: { create: { tenantId: fx.tenantId, code: held, isPrimary: true } } });
  const found = await products.list(fx.tenantId, fx.mainBranchId, { q: held, rangeStatus: "REFERENCE", take: 3 } as never);
  expect(found.items.map((p) => p.id)).toEqual([reference.id]);
  const added = await products.addReference(fx.tenantId, fx.ownerId, reference.id, { barcode: held, sellingPrice: 10 } as never);
  expect(added.barcodes.map((row) => row.code)).toEqual([held]);
});

it("finds a product by the other spelling of its UPC", async () => {
  const code = `0${String(Date.now()).slice(-11)}`;
  const product = await create({ name: `Upc ${code}`, barcode: code });
  expect((await list({ q: code })).items.map((p) => p.id)).toContain(product.id);
  expect((await list({ q: `0${code}` })).items.map((p) => p.id)).toContain(product.id);
});
