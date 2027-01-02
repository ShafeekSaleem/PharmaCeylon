import { randomUUID } from "node:crypto";
import { type PrismaClient } from "@prisma/client";
import { AuditService } from "../../src/audit/audit.service";
import { CategoryTaxonomyService } from "../../src/catalog/category-taxonomy.service";
import { StockService } from "../../src/inventory/stock/stock.service";
import { ownCodeSerial } from "../../src/products/barcode.util";
import { OwnBarcodeService } from "../../src/products/own-barcode.service";
import { ProductBarcodeService } from "../../src/products/product-barcode.service";
import { ProductInsightsService } from "../../src/products/product-insights.service";
import { ProductPriceService } from "../../src/products/product-price.service";
import { ProductQuickEditService } from "../../src/products/product-quick-edit.service";
import { ProductsService } from "../../src/products/products.service";
import { UnknownBarcodeService } from "../../src/products/unknown-barcode.service";
import { createPrisma, createStockedBatch, createTenant, type TenantFixture } from "./fixtures";

/** PD1 #559: own codes and labels, the grid, and codes a counter doesn't know. */
const prisma: PrismaClient = createPrisma();
const audit = new AuditService(prisma as never);
const prices = new ProductPriceService(prisma as never, audit);
const meta = { syncProductCategories: async () => undefined, syncProductTags: async () => undefined };
const products = new ProductsService(prisma as never, audit, meta as never, prices);
const barcodes = new ProductBarcodeService(prisma as never, audit);
const own = new OwnBarcodeService(prisma as never, audit);
const grid = new ProductQuickEditService(prisma as never, products);
const unknown = new UnknownBarcodeService(prisma as never, audit);
const insights = new ProductInsightsService(prisma as never, new CategoryTaxonomyService(prisma as never));
const stock = new StockService();
let fx: TenantFixture;
let n = 0;
const code = () => String(4_790_000_000_000 + ++n);
const create = (over: Record<string, unknown> = {}) =>
  products.create(fx.tenantId, fx.ownerId, { name: `Item ${randomUUID().slice(0, 6)}`, ...over } as never);
const priceOf = async (id: string) => (await prisma.product.findUniqueOrThrow({ where: { id } })).sellingPrice?.toFixed(2);

beforeAll(async () => {
  fx = await createTenant(prisma, "pd3");
});
afterAll(() => prisma.$disconnect());

it("makes each product its own code, steps over used ones, and leaves a maker's code alone", async () => {
  const [a, b, c] = [await create(), await create(), await create({ barcode: code() })];
  // An old system already printed the first code.
  await create({ barcode: "2000000000015" });
  const made = await own.make(fx.tenantId, fx.ownerId, [a.id, b.id, c.id]);
  expect(made.codes.map((row) => row.made)).toEqual([true, true, false]);
  expect(made.codes.slice(0, 2).map((row) => ownCodeSerial(row.code))).toEqual([2, 3]);
  expect((await own.make(fx.tenantId, fx.ownerId, [a.id])).codes[0]).toEqual({ productId: a.id, code: made.codes[0]!.code, made: false });

  // Taking the code off doesn't free it: labels with it are still on packs.
  const row = (await barcodes.list(fx.tenantId, b.id))[0]!;
  await barcodes.remove(fx.tenantId, fx.ownerId, b.id, row.id);
  expect(ownCodeSerial((await own.make(fx.tenantId, fx.ownerId, [b.id])).codes[0]!.code)).toBe(4);
});

it("gives two people making codes at once different ones", async () => {
  const items = [];
  for (let i = 0; i < 6; i += 1) items.push(await create());
  const made = await Promise.all(items.map((item) => own.make(fx.tenantId, fx.ownerId, [item.id])));
  expect(new Set(made.map((row) => row.codes[0]!.code)).size).toBe(6);
});

it("queues products without a code, most in stock first, and says what a label needs", async () => {
  const [few, many] = [await create({ sellingPrice: 185 }), await create({ sellingPrice: 240 })];
  await createStockedBatch(prisma, stock, { ...fx, productId: few.id }, { qty: 3 });
  await createStockedBatch(prisma, stock, { ...fx, productId: many.id }, { qty: 48 });
  const queue = await own.queue(fx.tenantId, fx.mainBranchId, 2);
  expect(queue.items.map((row) => [row.id, row.qtyOnHand, row.price])).toEqual([[many.id, 48, "240.00"], [few.id, 3, "185.00"]]);
  expect(queue.total).toBe((await insights.summary(fx.tenantId, fx.mainBranchId)).noBarcode);

  await own.make(fx.tenantId, fx.ownerId, [many.id]);
  await prices.set(fx.tenantId, fx.ownerId, many.id, { branchPrices: [{ branchId: fx.mainBranchId, sellingPrice: 235 }] });
  const { items } = await own.labels(fx.tenantId, fx.mainBranchId, [few.id, many.id]);
  expect(items).toMatchObject([
    { id: few.id, barcode: null, ownCode: false, qtyOnHand: 3 },
    { id: many.id, ownCode: true, price: "235.00", qtyOnHand: 48, expiryDate: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) },
  ]);
});

it("saves the rows it can and explains the ones it can't", async () => {
  const taken = code();
  const owner = await create({ name: "Budecort 200", barcode: taken });
  const good = await create({ sellingPrice: 480, reorderLevel: 30 });
  const over = await create({ sellingPrice: 210, maxRetailPrice: 228 });
  const clash = await create({ reorderLevel: 1 });
  const moved = await create({ sellingPrice: 100 });
  await prices.set(fx.tenantId, fx.ownerId, moved.id, { sellingPrice: 110 });
  const { results } = await grid.save(fx.tenantId, fx.ownerId, {
    rows: [
      { productId: good.id, sellingPrice: 498, priceWas: 480, reorderLevel: 40, barcode: code() },
      { productId: over.id, sellingPrice: 235, priceWas: 210, reorderLevel: 9 },
      { productId: clash.id, barcode: taken, reorderLevel: 9 },
      { productId: moved.id, sellingPrice: 120, priceWas: 100 },
      { productId: randomUUID(), reorderLevel: 1 },
    ],
  });
  expect(results.map((row) => (row.ok ? "ok" : row.code))).toEqual(["ok", "PRICE_OVER_MAXIMUM", "BARCODE_TAKEN", "PRICE_MOVED", null]);
  expect(await priceOf(good.id)).toBe("498.00");
  // A refused row keeps nothing of what was typed, not even the boxes that were fine.
  expect(await prisma.product.findUniqueOrThrow({ where: { id: over.id } })).toMatchObject({ reorderLevel: 0 });
  expect(await prisma.product.findUniqueOrThrow({ where: { id: clash.id } })).toMatchObject({ reorderLevel: 1, barcode: null });
  expect(await priceOf(moved.id)).toBe("110.00");
  expect((await barcodes.lookup(fx.tenantId, taken)).match?.product.id).toBe(owner.id);
  expect((await prices.history(fx.tenantId, good.id))[0]).toMatchObject({ source: "quick_edit", oldPrice: "480.00", newPrice: "498.00" });
});

it("finds low margins and prices over the maximum, and hides costs from who can't see them", async () => {
  const thin = await create({ name: "Thin margin", sellingPrice: 100 });
  const batch = await createStockedBatch(prisma, stock, { ...fx, productId: thin.id }, { qty: 2 });
  await prisma.batch.update({ where: { id: batch }, data: { costPrice: 90 } });
  const over = await create({ name: "Over maximum", sellingPrice: 100 });
  await prisma.product.update({ where: { id: over.id }, data: { maxRetailPrice: 90 } });
  const list = async (view: "low_margin" | "over_max", canViewCost = true) =>
    (await grid.list(fx.tenantId, fx.mainBranchId, { view, take: 200 }, { canViewCost })).items;
  expect((await list("low_margin")).find((row) => row.id === thin.id)).toMatchObject({ lastCost: "90.00", marginPercent: 10 });
  expect((await list("over_max")).map((row) => row.id)).toEqual([over.id]);
  expect((await list("over_max", false))[0]).toMatchObject({ lastCost: null, marginPercent: null });
  const counts = await grid.counts(fx.tenantId, fx.mainBranchId, { canViewCost: true });
  expect(counts).toMatchObject({ overMaximum: 1, lowMargin: (await list("low_margin")).length });
  expect((await grid.counts(fx.tenantId, fx.mainBranchId, { canViewCost: false })).lowMargin).toBeNull();
  expect((await grid.prices(fx.tenantId, fx.mainBranchId, { view: "over_max" })).items).toEqual([
    { id: over.id, name: "Over maximum", price: "100.00", maximum: "90.00" },
  ]);
});

it("keeps a code no product has until one gets it", async () => {
  const scan = (value: string) => unknown.report(fx.tenantId, fx.mainBranchId, fx.ownerId, value);
  const open = async () => (await unknown.list(fx.tenantId)).items;
  const upc = "036000291452";
  expect(await scan(upc)).toEqual({ recorded: true, product: null });
  // The same pack read by a scanner that adds the leading zero.
  await scan(`0${upc}`);
  expect(await open()).toMatchObject([{ code: upc, scans: 2, branchName: expect.any(String), register: null }]);
  expect((await insights.summary(fx.tenantId, fx.mainBranchId)).unknownBarcodes).toBe(1);
  await expect(scan("panadol")).rejects.toThrow("isn't a barcode");

  const row = await create({ name: "Kleenex", barcode: `0${upc}` });
  expect(await open()).toEqual([]);
  expect(await scan(upc)).toEqual({ recorded: false, product: { name: "Kleenex", isActive: true } });
  await products.update(fx.tenantId, fx.ownerId, row.id, { barcode: "" });
  expect(await open()).toHaveLength(1);

  await unknown.ignore(fx.tenantId, fx.ownerId, (await open())[0]!.id);
  await scan(upc);
  expect(await open()).toEqual([]);
});

it("makes the codes it can, and leaves a clash for someone to settle", async () => {
  const taken = code();
  const [owner, clash, bare] = [await create({ name: "Panadol", barcode: taken }), await create({ name: "Panadeine" }), await create()];
  await prisma.product.update({ where: { id: clash.id }, data: { barcode: taken } });
  const made = await own.make(fx.tenantId, fx.ownerId, [clash.id, bare.id]);
  expect(made.codes.map((row) => row.productId)).toEqual([bare.id]);
  expect(made.skipped).toEqual([{ productId: clash.id, message: expect.stringContaining("belongs to Panadol") }]);
  expect((await barcodes.clashes(fx.tenantId)).map((row) => [row.productId, row.ownerId])).toContainEqual([clash.id, owner.id]);
});

it("prints the price the counter charges for the stock on the shelf", async () => {
  const item = await create({ sellingPrice: 100 });
  await createStockedBatch(prisma, stock, { ...fx, productId: item.id }, { qty: 5 });
  await prisma.batch.updateMany({ where: { productId: item.id }, data: { sellingPrice: 95 } });
  const price = async () => (await own.labels(fx.tenantId, fx.mainBranchId, [item.id])).items[0]!.price;
  expect(await price()).toBe("95.00");
  // Two prices on the shelf: a label can't know which pack it goes on.
  const second = await createStockedBatch(prisma, stock, { ...fx, productId: item.id }, { qty: 5 });
  await prisma.batch.updateMany({ where: { id: second }, data: { sellingPrice: 97 } });
  expect(await price()).toBe("100.00");
});

it("answers a save sent twice as saved", async () => {
  const item = await create({ sellingPrice: 100 });
  const rows = [{ productId: item.id, sellingPrice: 120, priceWas: 100 }];
  await grid.save(fx.tenantId, fx.ownerId, { rows });
  expect((await grid.save(fx.tenantId, fx.ownerId, { rows })).results).toEqual([{ productId: item.id, ok: true }]);
  expect((await prices.history(fx.tenantId, item.id)).filter((row) => row.newPrice === "120.00")).toHaveLength(1);
});
