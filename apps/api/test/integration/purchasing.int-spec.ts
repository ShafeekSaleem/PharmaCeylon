import { AccessService } from "../../src/security/access.service";
import { ManagementApprovalsService } from "../../src/security/management-approvals.service";
import type { RequestUser } from "../../src/security/interfaces/authenticated-request.interface";
import { randomUUID } from "node:crypto";
import { BadRequestException } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { AuditService } from "../../src/audit/audit.service";
import { StockReadService } from "../../src/inventory/stock/stock-read.service";
import { findStockProjectionMismatches } from "../../src/inventory/stock/stock-projection";
import { StockService } from "../../src/inventory/stock/stock.service";
import { PurchasingService } from "../../src/purchasing/purchasing.service";
import { ProductPriceService } from "../../src/products/product-price.service";
import { HeldDeliveryService } from "../../src/purchasing/held-delivery.service";
import { SuppliersService } from "../../src/suppliers/suppliers.service";
import { nextDocumentNumber } from "../../src/common/document-sequence.util";
import {
  actor,
  batchTotals,
  createPrisma,
  createTenant,
  daysFromToday,
  type TenantFixture,
} from "./fixtures";

/**
 * Buying in packs, and deliveries that match what actually arrived.
 *
 * These run against a real PostgreSQL because the things that used to go wrong here — a second
 * branch's first document number, a batch already in stock at another cost, running receipt
 * totals — are all about what the database does under concurrency and constraints, not about
 * what a mocked client returns.
 */
describe("Purchasing against PostgreSQL", () => {
  let prisma: PrismaClient;
  let stock: StockService;
  let audit: AuditService;
  let fx: TenantFixture;

  const purchasing = () =>
    new PurchasingService(
      prisma as never,
      audit,
      stock,
      new StockReadService(prisma as never),
    );
  const receiver = () => actor(fx.clerkId, ["purchasing.receive"]);
  const approver = () => actor(fx.managerId, ["purchasing.receive", "purchasing.approve"]);

  const today = () => daysFromToday(0).toISOString().slice(0, 10);
  const expiry = () => daysFromToday(400).toISOString().slice(0, 10);

  async function issuedOrder(
    items: Array<Record<string, unknown>>,
    branchId = fx.mainBranchId,
  ): Promise<string> {
    const po = await purchasing().createPurchaseOrder(fx.tenantId, branchId, fx.managerId, {
      supplierId: fx.supplierId,
      items: items as never,
    } as never);
    await purchasing().issuePurchaseOrder(fx.tenantId, branchId, fx.managerId, po.id);
    return po.id;
  }

  beforeAll(async () => {
    prisma = createPrisma();
    stock = new StockService();
    audit = new AuditService(prisma as never);
    fx = await createTenant(prisma, "purch");
    await prisma.userBranchRole.createMany({ data: [
      { tenantId: fx.tenantId, branchId: fx.mainBranchId, userId: fx.managerId, role: "manager" },
      { tenantId: fx.tenantId, branchId: fx.mainBranchId, userId: fx.ownerId, role: "owner" },
      { tenantId: fx.tenantId, branchId: fx.mainBranchId, userId: fx.clerkId, role: "inventory_clerk" },
    ] });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe("ordering in packs", () => {
    it("multiplies packs out into units and keeps the pack that was agreed", async () => {
      await prisma.product.update({
        where: { id: fx.productId },
        data: { unitsPerPack: 24, packLabel: "Carton of 24" },
      });

      const poId = await issuedOrder([
        { productId: fx.productId, orderedPacks: 20, packCost: "1200.00", taxPercent: 0 },
      ]);
      const line = await prisma.purchaseOrderItem.findFirstOrThrow({
        where: { purchaseOrderId: poId },
      });

      expect(line.orderedQty).toBe(480);
      expect(line.orderedPacks).toBe(20);
      expect(line.unitsPerPack).toBe(24);
      expect(line.unitCost.toString()).toBe("50");
      // Re-packing the product later must not restate what this order agreed.
      await prisma.product.update({ where: { id: fx.productId }, data: { unitsPerPack: 12 } });
      const after = await prisma.purchaseOrderItem.findFirstOrThrow({ where: { id: line.id } });
      expect(after.unitsPerPack).toBe(24);
      await prisma.product.update({ where: { id: fx.productId }, data: { unitsPerPack: 24 } });
    });

    it("prices a line from the supplier's list when the buyer doesn't type a cost", async () => {
      const suppliers = new SuppliersService(prisma as never, audit);
      await suppliers.upsertPrice(fx.tenantId, fx.managerId, fx.supplierId, {
        productId: fx.productId,
        unitsPerPack: 24,
        packCost: "960.00",
      });

      const poId = await issuedOrder([
        { productId: fx.productId, orderedPacks: 2, taxPercent: 0 },
      ]);
      const line = await prisma.purchaseOrderItem.findFirstOrThrow({
        where: { purchaseOrderId: poId },
      });
      expect(line.unitCost.toString()).toBe("40");
      expect(line.orderedQty).toBe(48);
    });
  });

  describe("receiving", () => {
    it("books free goods onto the shelf and spreads the cost across them", async () => {
      const poId = await issuedOrder([
        { productId: fx.productId, orderedQty: 10, unitCost: "100.00", taxPercent: 0 },
      ]);
      const batchNo = `FREE-${randomUUID().slice(0, 6)}`;

      await purchasing().receiveGoods(fx.tenantId, fx.mainBranchId, fx.clerkId, receiver(), {
        purchaseOrderId: poId,
        receivedOn: today(),
        lines: [
          {
            productId: fx.productId,
            batchNo,
            expiryDate: expiry(),
            receivedQty: 10,
            freeQty: 1,
            costPrice: "100.00",
            sellingPrice: "150.00",
          },
        ],
      });

      const batch = await prisma.batch.findFirstOrThrow({
        where: { tenantId: fx.tenantId, batchNo },
      });
      const totals = await batchTotals(prisma, batch.id);
      expect(totals.onHand).toBe(11);
      expect(totals.available).toBe(11);
      // 1000 paid for 11 units on the shelf.
      expect(batch.costPrice.toString()).toBe("90.91");

      const line = await prisma.purchaseOrderItem.findFirstOrThrow({
        where: { purchaseOrderId: poId },
      });
      // The bonus was never ordered, so it does not close the line.
      expect(line.receivedQty).toBe(10);
      expect(line.freeQty).toBe(1);
      const po = await prisma.purchaseOrder.findFirstOrThrow({ where: { id: poId } });
      expect(po.status).toBe("received");
    });

    it("quarantines damaged units against the delivery instead of dropping them", async () => {
      const poId = await issuedOrder([
        { productId: fx.productId, orderedQty: 10, unitCost: "100.00", taxPercent: 0 },
      ]);
      const batchNo = `DMG-${randomUUID().slice(0, 6)}`;

      const receipt = await purchasing().receiveGoods(
        fx.tenantId,
        fx.mainBranchId,
        fx.clerkId,
        receiver(),
        {
          purchaseOrderId: poId,
          receivedOn: today(),
          lines: [
            {
              productId: fx.productId,
              batchNo,
              expiryDate: expiry(),
              receivedQty: 8,
              rejectedQty: 2,
              rejectedReason: "Crushed carton",
              costPrice: "100.00",
              sellingPrice: "150.00",
            },
          ],
        },
      );

      const batch = await prisma.batch.findFirstOrThrow({
        where: { tenantId: fx.tenantId, batchNo },
      });
      const totals = await batchTotals(prisma, batch.id);
      expect(totals.onHand).toBe(10);
      expect(totals.quarantined).toBe(2);
      expect(totals.available).toBe(8);

      const holds = await prisma.stockLedger.findMany({
        where: { batchId: batch.id, movementType: "quarantine_hold" },
      });
      expect(holds).toHaveLength(2); // the pair that nets to zero on hand
      expect(holds.every((row) => row.referenceId === receipt!.id)).toBe(true);
      expect(holds.some((row) => row.reason === "Crushed carton")).toBe(true);

      // Rejected units still owe a replacement, so the order stays open.
      const po = await prisma.purchaseOrder.findFirstOrThrow({ where: { id: poId } });
      expect(po.status).toBe("partially_received");
    });

    it("refuses a damaged quantity with no reason", async () => {
      const poId = await issuedOrder([
        { productId: fx.productId, orderedQty: 5, unitCost: "10.00", taxPercent: 0 },
      ]);
      await expect(
        purchasing().receiveGoods(fx.tenantId, fx.mainBranchId, fx.clerkId, receiver(), {
          purchaseOrderId: poId,
          receivedOn: today(),
          lines: [
            {
              productId: fx.productId,
              batchNo: `NOREASON-${randomUUID().slice(0, 6)}`,
              expiryDate: expiry(),
              receivedQty: 4,
              rejectedQty: 1,
              costPrice: "10.00",
              sellingPrice: "15.00",
            },
          ],
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it("needs an approver to accept more than was ordered, and books it when they do", async () => {
      const poId = await issuedOrder([
        { productId: fx.productId, orderedQty: 100, unitCost: "10.00", taxPercent: 0 },
      ]);
      const batchNo = `OVER-${randomUUID().slice(0, 6)}`;
      const line = {
        productId: fx.productId,
        batchNo,
        expiryDate: expiry(),
        receivedQty: 102,
        costPrice: "10.00",
        sellingPrice: "15.00",
      };

      // Tolerance defaults to zero: a clerk cannot wave it through.
      await expect(
        purchasing().receiveGoods(fx.tenantId, fx.mainBranchId, fx.clerkId, receiver(), {
          purchaseOrderId: poId,
          receivedOn: today(),
          lines: [line],
        }),
      ).rejects.toMatchObject({ response: { code: "OVER_DELIVERY" } });

      // Asking to accept is not enough on its own — the permission is what counts.
      await expect(
        purchasing().receiveGoods(fx.tenantId, fx.mainBranchId, fx.clerkId, receiver(), {
          purchaseOrderId: poId,
          receivedOn: today(),
          acceptOverDelivery: true,
          lines: [line],
        }),
      ).rejects.toMatchObject({ response: { code: "OVER_DELIVERY" } });

      await purchasing().receiveGoods(fx.tenantId, fx.mainBranchId, fx.managerId, approver(), {
        purchaseOrderId: poId,
        receivedOn: today(),
        acceptOverDelivery: true,
        lines: [line],
      });

      const batch = await prisma.batch.findFirstOrThrow({
        where: { tenantId: fx.tenantId, batchNo },
      });
      expect((await batchTotals(prisma, batch.id)).onHand).toBe(102);
    });

    it("accepts a small over-delivery on its own once the tenant allows a tolerance", async () => {
      await prisma.tenantSettings.upsert({
        where: { tenantId: fx.tenantId },
        create: { tenantId: fx.tenantId, goodsReceiptOverTolerancePercent: "5" },
        update: { goodsReceiptOverTolerancePercent: "5" },
      });
      const poId = await issuedOrder([
        { productId: fx.productId, orderedQty: 100, unitCost: "10.00", taxPercent: 0 },
      ]);
      const batchNo = `TOL-${randomUUID().slice(0, 6)}`;

      await purchasing().receiveGoods(fx.tenantId, fx.mainBranchId, fx.clerkId, receiver(), {
        purchaseOrderId: poId,
        receivedOn: today(),
        lines: [
          {
            productId: fx.productId,
            batchNo,
            expiryDate: expiry(),
            receivedQty: 104,
            costPrice: "10.00",
            sellingPrice: "15.00",
          },
        ],
      });

      const batch = await prisma.batch.findFirstOrThrow({
        where: { tenantId: fx.tenantId, batchNo },
      });
      expect((await batchTotals(prisma, batch.id)).onHand).toBe(104);
      await prisma.tenantSettings.update({
        where: { tenantId: fx.tenantId },
        data: { goodsReceiptOverTolerancePercent: "0" },
      });
    });

    it("asks before changing the cost of a batch already in stock, and posts nothing meanwhile", async () => {
      const batchNo = `COST-${randomUUID().slice(0, 6)}`;
      const firstPo = await issuedOrder([
        { productId: fx.productId, orderedQty: 10, unitCost: "100.00", taxPercent: 0 },
      ]);
      await purchasing().receiveGoods(fx.tenantId, fx.mainBranchId, fx.clerkId, receiver(), {
        purchaseOrderId: firstPo,
        receivedOn: today(),
        lines: [
          {
            productId: fx.productId,
            batchNo,
            expiryDate: expiry(),
            receivedQty: 10,
            costPrice: "100.00",
            sellingPrice: "150.00",
          },
        ],
      });

      const secondPo = await issuedOrder([
        { productId: fx.productId, orderedQty: 10, unitCost: "120.00", taxPercent: 0 },
      ]);
      const dearerLine = {
        productId: fx.productId,
        batchNo,
        expiryDate: expiry(),
        receivedQty: 10,
        costPrice: "120.00",
        sellingPrice: "150.00",
      };

      await expect(
        purchasing().receiveGoods(fx.tenantId, fx.mainBranchId, fx.clerkId, receiver(), {
          purchaseOrderId: secondPo,
          receivedOn: today(),
          lines: [dearerLine],
        }),
      ).rejects.toMatchObject({ response: { code: "COST_CONFLICT" } });

      const batch = await prisma.batch.findFirstOrThrow({
        where: { tenantId: fx.tenantId, batchNo },
      });
      // The refusal rolled everything back: no units, no GRN, cost untouched.
      expect((await batchTotals(prisma, batch.id)).onHand).toBe(10);
      expect(batch.costPrice.toString()).toBe("100");
      expect(
        await prisma.goodsReceipt.count({ where: { purchaseOrderId: secondPo } }),
      ).toBe(0);

      await purchasing().receiveGoods(fx.tenantId, fx.mainBranchId, fx.clerkId, receiver(), {
        purchaseOrderId: secondPo,
        receivedOn: today(),
        lines: [{ ...dearerLine, onCostConflict: "update_cost" }],
      });
      const repriced = await prisma.batch.findFirstOrThrow({ where: { id: batch.id } });
      expect(repriced.costPrice.toString()).toBe("120");
      expect((await batchTotals(prisma, batch.id)).onHand).toBe(20);
    });

    it("keeps the old cost when asked to, without losing the units", async () => {
      const batchNo = `KEEP-${randomUUID().slice(0, 6)}`;
      const firstPo = await issuedOrder([
        { productId: fx.productId, orderedQty: 5, unitCost: "50.00", taxPercent: 0 },
      ]);
      await purchasing().receiveGoods(fx.tenantId, fx.mainBranchId, fx.clerkId, receiver(), {
        purchaseOrderId: firstPo,
        receivedOn: today(),
        lines: [
          {
            productId: fx.productId,
            batchNo,
            expiryDate: expiry(),
            receivedQty: 5,
            costPrice: "50.00",
            sellingPrice: "80.00",
          },
        ],
      });
      const secondPo = await issuedOrder([
        { productId: fx.productId, orderedQty: 5, unitCost: "60.00", taxPercent: 0 },
      ]);
      await purchasing().receiveGoods(fx.tenantId, fx.mainBranchId, fx.clerkId, receiver(), {
        purchaseOrderId: secondPo,
        receivedOn: today(),
        lines: [
          {
            productId: fx.productId,
            batchNo,
            expiryDate: expiry(),
            receivedQty: 5,
            costPrice: "60.00",
            sellingPrice: "80.00",
            onCostConflict: "keep_existing",
          },
        ],
      });

      const batch = await prisma.batch.findFirstOrThrow({
        where: { tenantId: fx.tenantId, batchNo },
      });
      expect(batch.costPrice.toString()).toBe("50");
      expect((await batchTotals(prisma, batch.id)).onHand).toBe(10);
    });

    it("counts a delivery in packs and teaches the price list what was paid", async () => {
      const poId = await issuedOrder([
        { productId: fx.productId, orderedPacks: 5, packCost: "1200.00", taxPercent: 0 },
      ]);
      const batchNo = `PACK-${randomUUID().slice(0, 6)}`;

      // 1320 a carton against the 1200 agreed, so an approver accepts the 10% rise.
      await purchasing().receiveGoods(fx.tenantId, fx.mainBranchId, fx.managerId, approver(), {
        purchaseOrderId: poId,
        receivedOn: today(),
        acceptPriceVariance: true,
        lines: [
          {
            productId: fx.productId,
            batchNo,
            expiryDate: expiry(),
            packs: 5,
            unitsPerPack: 24,
            packCost: "1320.00",
            sellingPrice: "90.00",
          },
        ],
      });

      const batch = await prisma.batch.findFirstOrThrow({
        where: { tenantId: fx.tenantId, batchNo },
      });
      expect((await batchTotals(prisma, batch.id)).onHand).toBe(120);

      const price = await prisma.supplierProductPrice.findFirstOrThrow({
        where: { tenantId: fx.tenantId, supplierId: fx.supplierId, productId: fx.productId },
      });
      // Agreed price stays where the buyer put it; "last paid" follows the delivery.
      expect(price.lastUnitCost?.toString()).toBe("55");
      expect(price.unitCost.toString()).toBe("40");
    });

    it("leaves batch totals agreeing with the ledger after all of it", async () => {
      expect(await findStockProjectionMismatches(prisma, fx.tenantId)).toEqual([]);
    });
  });

  describe("the product's price (PD1 #559)", () => {
    const receive = (poId: string, batchNo: string, sellingPrice: string, over: Record<string, unknown> = {}) =>
      purchasing().receiveGoods(fx.tenantId, fx.mainBranchId, fx.clerkId, receiver(), {
        purchaseOrderId: poId,
        receivedOn: today(),
        lines: [{ productId: product.id, batchNo, expiryDate: expiry(), receivedQty: 5, costPrice: "50.00", sellingPrice, ...over }],
      } as never);
    const order = () => issuedOrder([{ productId: product.id, orderedQty: 5, unitCost: "50.00", taxPercent: 0 }]);
    const starting = async (poId: string) =>
      (await purchasing().getPurchaseOrder(fx.tenantId, fx.mainBranchId, poId)).items[0]!.startingPrice;
    let product: { id: string };

    it("offers a price set for new deliveries on the next delivery, and the batch takes it", async () => {
      product = await prisma.product.create({ data: { tenantId: fx.tenantId, sku: randomUUID(), name: "Repriced" } });
      const prices = new ProductPriceService(prisma as never, audit);
      const first = await order();
      expect(await starting(first)).toBeNull();
      await receive(first, "PRICE-1", "100.00");
      await prices.set(fx.tenantId, fx.ownerId, product.id, { sellingPrice: 150, applyTo: "deliveries" });
      const second = await order();
      const offered = await starting(second);
      expect(offered).toBe("150.00");
      await receive(second, "PRICE-2", offered!);
      const batches = await prisma.batch.findMany({ where: { productId: product.id }, orderBy: { batchNo: "asc" } });
      expect(batches.map((b) => b.sellingPrice.toFixed(2))).toEqual(["100.00", "150.00"]);
    });

    it("doesn't price the product from a line whose batch kept its own price", async () => {
      await prisma.product.update({ where: { id: product.id }, data: { sellingPrice: null, maxRetailPrice: 120 } });
      await receive(await order(), "PRICE-1", "250.00");
      expect((await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).sellingPrice).toBeNull();
    });
  });

  describe("a batch number already on file", () => {
    async function receivedBatch(batchNo: string, expiryDays = 400) {
      const poId = await issuedOrder([
        { productId: fx.productId, orderedQty: 10, unitCost: "50.00", taxPercent: 0 },
      ]);
      await purchasing().receiveGoods(fx.tenantId, fx.mainBranchId, fx.clerkId, receiver(), {
        purchaseOrderId: poId,
        receivedOn: today(),
        lines: [
          {
            productId: fx.productId,
            batchNo,
            expiryDate: daysFromToday(expiryDays).toISOString().slice(0, 10),
            receivedQty: 10,
            costPrice: "50.00",
            sellingPrice: "80.00",
          },
        ],
      });
      return batchNo;
    }

    it("tells the form the expiry it already holds", async () => {
      const batchNo = `LOOK-${randomUUID().slice(0, 6)}`;
      await receivedBatch(batchNo);

      const found = await purchasing().lookupBatch(
        fx.tenantId,
        fx.mainBranchId,
        fx.productId,
        ` ${batchNo} `,
      );
      expect(found).toMatchObject({
        exists: true,
        expiryDate: daysFromToday(400).toISOString().slice(0, 10),
        onHand: 10,
        needsExpiryReview: false,
      });
      expect(
        await purchasing().lookupBatch(fx.tenantId, fx.mainBranchId, fx.productId, "no-such-batch"),
      ).toEqual({ exists: false });
    });

    it("withholds the cost from a lookup by someone who may not see costs", async () => {
      const batchNo = `LOOKC-${randomUUID().slice(0, 6)}`;
      await receivedBatch(batchNo);
      const found = await purchasing().lookupBatch(
        fx.tenantId,
        fx.mainBranchId,
        fx.productId,
        batchNo,
        { canViewCost: false },
      );
      expect(found).toMatchObject({ exists: true, costPrice: null });
    });

    it("asks which expiry is right instead of refusing outright", async () => {
      const batchNo = `EXP-${randomUUID().slice(0, 6)}`;
      await receivedBatch(batchNo);
      const poId = await issuedOrder([
        { productId: fx.productId, orderedQty: 5, unitCost: "50.00", taxPercent: 0 },
      ]);
      const line = {
        productId: fx.productId,
        batchNo,
        expiryDate: daysFromToday(430).toISOString().slice(0, 10),
        receivedQty: 5,
        costPrice: "50.00",
        sellingPrice: "80.00",
      };

      await expect(
        purchasing().receiveGoods(fx.tenantId, fx.mainBranchId, fx.clerkId, receiver(), {
          purchaseOrderId: poId,
          receivedOn: today(),
          lines: [line],
        }),
      ).rejects.toMatchObject({
        response: {
          code: "EXPIRY_CONFLICT",
          expiryConflicts: [expect.objectContaining({ canCorrect: false })],
        },
      });

      await purchasing().receiveGoods(fx.tenantId, fx.mainBranchId, fx.clerkId, receiver(), {
        purchaseOrderId: poId,
        receivedOn: today(),
        lines: [{ ...line, onExpiryConflict: "use_existing" }],
      });
      const batch = await prisma.batch.findFirstOrThrow({
        where: { tenantId: fx.tenantId, batchNo },
      });
      expect(batch.expiryDate.toISOString().slice(0, 10)).toBe(
        daysFromToday(400).toISOString().slice(0, 10),
      );
      expect((await batchTotals(prisma, batch.id)).onHand).toBe(15);
    });

    it("refuses to rewrite a confirmed expiry even when asked to", async () => {
      const batchNo = `EXPF-${randomUUID().slice(0, 6)}`;
      await receivedBatch(batchNo);
      const poId = await issuedOrder([
        { productId: fx.productId, orderedQty: 5, unitCost: "50.00", taxPercent: 0 },
      ]);
      await expect(
        purchasing().receiveGoods(fx.tenantId, fx.mainBranchId, fx.managerId, approver(), {
          purchaseOrderId: poId,
          receivedOn: today(),
          lines: [
            {
              productId: fx.productId,
              batchNo,
              expiryDate: daysFromToday(430).toISOString().slice(0, 10),
              receivedQty: 5,
              costPrice: "50.00",
              sellingPrice: "80.00",
              onExpiryConflict: "correct_existing",
            },
          ],
        }),
      ).rejects.toThrow(/different batch number/);
    });

    it("corrects an imported placeholder expiry, which is the one kind that may move", async () => {
      const batchNo = `EXPI-${randomUUID().slice(0, 6)}`;
      const imported = await prisma.batch.create({
        data: {
          tenantId: fx.tenantId,
          branchId: fx.mainBranchId,
          productId: fx.productId,
          batchNo,
          expiryDate: daysFromToday(3650),
          needsExpiryReview: true,
          costPrice: "50.00",
          sellingPrice: "80.00",
          supplierId: fx.supplierId,
        },
      });
      const poId = await issuedOrder([
        { productId: fx.productId, orderedQty: 5, unitCost: "50.00", taxPercent: 0 },
      ]);
      const realExpiry = daysFromToday(200).toISOString().slice(0, 10);

      await purchasing().receiveGoods(
        fx.tenantId,
        fx.mainBranchId,
        fx.managerId,
        actor(fx.managerId, ["purchasing.receive", "purchasing.approve", "inventory.manage"]),
        {
          purchaseOrderId: poId,
          receivedOn: today(),
          lines: [
            {
              productId: fx.productId,
              batchNo,
              expiryDate: realExpiry,
              receivedQty: 5,
              costPrice: "50.00",
              sellingPrice: "80.00",
              onExpiryConflict: "correct_existing",
            },
          ],
        },
      );

      const corrected = await prisma.batch.findFirstOrThrow({ where: { id: imported.id } });
      expect(corrected.expiryDate.toISOString().slice(0, 10)).toBe(realExpiry);
      expect(corrected.needsExpiryReview).toBe(false);
      const audit = await prisma.auditEvent.findFirst({
        where: { entityId: imported.id, eventName: "batch.expiry_confirmed" },
      });
      expect(audit).not.toBeNull();
    });

    it("needs inventory rights to correct an unconfirmed expiry", async () => {
      const batchNo = `EXPN-${randomUUID().slice(0, 6)}`;
      await prisma.batch.create({
        data: {
          tenantId: fx.tenantId,
          branchId: fx.mainBranchId,
          productId: fx.productId,
          batchNo,
          expiryDate: daysFromToday(3650),
          needsExpiryReview: true,
          costPrice: "50.00",
          sellingPrice: "80.00",
          supplierId: fx.supplierId,
        },
      });
      const poId = await issuedOrder([
        { productId: fx.productId, orderedQty: 5, unitCost: "50.00", taxPercent: 0 },
      ]);
      await expect(
        purchasing().receiveGoods(fx.tenantId, fx.mainBranchId, fx.clerkId, receiver(), {
          purchaseOrderId: poId,
          receivedOn: today(),
          lines: [
            {
              productId: fx.productId,
              batchNo,
              expiryDate: daysFromToday(200).toISOString().slice(0, 10),
              receivedQty: 5,
              costPrice: "50.00",
              sellingPrice: "80.00",
              onExpiryConflict: "correct_existing",
            },
          ],
        }),
      ).rejects.toThrow(/manage inventory/);
    });
  });

  describe("price variance", () => {
    async function setPriceTolerance(percent: string) {
      await prisma.tenantSettings.upsert({
        where: { tenantId: fx.tenantId },
        create: { tenantId: fx.tenantId, purchasePriceVarianceTolerancePercent: percent },
        update: { purchasePriceVarianceTolerancePercent: percent },
      });
    }

    function line(batchNo: string, costPrice: string) {
      return {
        productId: fx.productId,
        batchNo,
        expiryDate: expiry(),
        receivedQty: 10,
        costPrice,
        sellingPrice: "200.00",
      };
    }

    it("refuses a delivery billed above the agreed price, and says by how much", async () => {
      await setPriceTolerance("0");
      const poId = await issuedOrder([
        { productId: fx.productId, orderedQty: 10, unitCost: "120.00", taxPercent: 0 },
      ]);

      await expect(
        purchasing().receiveGoods(fx.tenantId, fx.mainBranchId, fx.clerkId, receiver(), {
          purchaseOrderId: poId,
          receivedOn: today(),
          lines: [line(`VAR-${randomUUID().slice(0, 6)}`, "140.00")],
        }),
      ).rejects.toMatchObject({
        response: {
          code: "PRICE_VARIANCE",
          priceRises: [expect.objectContaining({ variancePercent: 16.67 })],
        },
      });

      // Nothing was booked: no delivery, no stock, no invoice.
      expect(await prisma.goodsReceipt.count({ where: { purchaseOrderId: poId } })).toBe(0);
    });

    it("asking to accept is not enough — the permission is", async () => {
      await setPriceTolerance("0");
      const poId = await issuedOrder([
        { productId: fx.productId, orderedQty: 10, unitCost: "120.00", taxPercent: 0 },
      ]);
      await expect(
        purchasing().receiveGoods(fx.tenantId, fx.mainBranchId, fx.clerkId, receiver(), {
          purchaseOrderId: poId,
          receivedOn: today(),
          acceptPriceVariance: true,
          lines: [line(`VAR-${randomUUID().slice(0, 6)}`, "140.00")],
        }),
      ).rejects.toMatchObject({ response: { code: "PRICE_VARIANCE" } });
    });

    it("books it once an approver accepts, keeping both prices on the delivery", async () => {
      await setPriceTolerance("0");
      const poId = await issuedOrder([
        { productId: fx.productId, orderedQty: 10, unitCost: "120.00", taxPercent: 0 },
      ]);
      const batchNo = `VAR-${randomUUID().slice(0, 6)}`;

      const receipt = await purchasing().receiveGoods(
        fx.tenantId,
        fx.mainBranchId,
        fx.managerId,
        approver(),
        {
          purchaseOrderId: poId,
          receivedOn: today(),
          acceptPriceVariance: true,
          lines: [line(batchNo, "140.00")],
        },
      );

      const item = await prisma.goodsReceiptItem.findFirstOrThrow({
        where: { goodsReceiptId: receipt!.id },
      });
      expect(item.unitCost?.toString()).toBe("140");
      expect(item.orderedUnitCost?.toString()).toBe("120");

      // The order keeps what was agreed — it is the evidence the price moved.
      const poLine = await prisma.purchaseOrderItem.findFirstOrThrow({
        where: { purchaseOrderId: poId },
      });
      expect(poLine.unitCost.toString()).toBe("120");

      // Stock is valued at what was actually paid.
      const batch = await prisma.batch.findFirstOrThrow({
        where: { tenantId: fx.tenantId, batchNo },
      });
      expect(batch.costPrice.toString()).toBe("140");

      const audit = await prisma.auditEvent.findFirstOrThrow({
        where: { entityId: receipt!.id, eventName: "goods_receipt.posted" },
      });
      expect(JSON.stringify(audit.payload)).toContain("priceRisesAccepted");
    });

    it("lets a rise inside the tolerance through without anyone approving", async () => {
      await setPriceTolerance("5");
      const poId = await issuedOrder([
        { productId: fx.productId, orderedQty: 10, unitCost: "100.00", taxPercent: 0 },
      ]);
      const batchNo = `TOLP-${randomUUID().slice(0, 6)}`;

      await purchasing().receiveGoods(fx.tenantId, fx.mainBranchId, fx.clerkId, receiver(), {
        purchaseOrderId: poId,
        receivedOn: today(),
        lines: [line(batchNo, "104.00")],
      });

      const batch = await prisma.batch.findFirstOrThrow({
        where: { tenantId: fx.tenantId, batchNo },
      });
      expect(batch.costPrice.toString()).toBe("104");
      await setPriceTolerance("0");
    });

    it("never asks anyone to approve paying less than agreed", async () => {
      await setPriceTolerance("0");
      const poId = await issuedOrder([
        { productId: fx.productId, orderedQty: 10, unitCost: "120.00", taxPercent: 0 },
      ]);
      const batchNo = `DROP-${randomUUID().slice(0, 6)}`;

      await purchasing().receiveGoods(fx.tenantId, fx.mainBranchId, fx.clerkId, receiver(), {
        purchaseOrderId: poId,
        receivedOn: today(),
        lines: [line(batchNo, "90.00")],
      });

      const item = await prisma.goodsReceiptItem.findFirstOrThrow({
        where: { batch: { batchNo } },
      });
      expect(item.unitCost?.toString()).toBe("90");
      expect(item.orderedUnitCost?.toString()).toBe("120");
    });

    it("moves the supplier's agreed price only when asked to", async () => {
      await setPriceTolerance("0");
      const suppliers = new SuppliersService(prisma as never, audit);
      await suppliers.upsertPrice(fx.tenantId, fx.managerId, fx.supplierId, {
        productId: fx.productId,
        unitCost: "120.00",
      });

      const firstPo = await issuedOrder([
        { productId: fx.productId, orderedQty: 10, unitCost: "120.00", taxPercent: 0 },
      ]);
      await purchasing().receiveGoods(fx.tenantId, fx.mainBranchId, fx.managerId, approver(), {
        purchaseOrderId: firstPo,
        receivedOn: today(),
        acceptPriceVariance: true,
        lines: [line(`KEEPP-${randomUUID().slice(0, 6)}`, "140.00")],
      });
      let price = await prisma.supplierProductPrice.findFirstOrThrow({
        where: { tenantId: fx.tenantId, supplierId: fx.supplierId, productId: fx.productId },
      });
      expect(price.unitCost.toString()).toBe("120");
      expect(price.lastUnitCost?.toString()).toBe("140");

      const secondPo = await issuedOrder([
        { productId: fx.productId, orderedQty: 10, unitCost: "120.00", taxPercent: 0 },
      ]);
      await purchasing().receiveGoods(fx.tenantId, fx.mainBranchId, fx.managerId, approver(), {
        purchaseOrderId: secondPo,
        receivedOn: today(),
        acceptPriceVariance: true,
        updateSupplierPrice: true,
        lines: [line(`MOVEP-${randomUUID().slice(0, 6)}`, "140.00")],
      });
      price = await prisma.supplierProductPrice.findFirstOrThrow({
        where: { tenantId: fx.tenantId, supplierId: fx.supplierId, productId: fx.productId },
      });
      expect(price.unitCost.toString()).toBe("140");
    });
  });

  describe("deliveries held for approval", () => {
    const notifications = {
      notifyByPermission: jest.fn().mockResolvedValue(1), refreshApprovers: jest.fn().mockResolvedValue(1),
      notifyUser: jest.fn().mockResolvedValue(undefined),
    };
    const held = () =>
      new HeldDeliveryService(prisma as never, purchasing(), notifications as never, audit,
        new AccessService(prisma as never, {} as never), new ManagementApprovalsService(new AccessService(prisma as never, {} as never), audit));
    const liveUser = (userId = fx.managerId): RequestUser => ({ tenantId: fx.tenantId, userId, tokenVersion: 0,
      branchRoles: [], email: "held@it.test", fullName: "Held actor", authMethod: "bearer" });
    async function approvalInput(id: string) {
      const rows = await held().list(fx.tenantId, fx.mainBranchId, { canViewCost: true });
      const row = rows.find(row => row.id === id)!;
      return { approvalId: randomUUID(), ...row.approvalReview };
    }
    const approve = async (id: string, userId = fx.managerId) => held().accept(liveUser(userId), fx.mainBranchId, id, await approvalInput(id));
    const post = async (id: string) => held().post(liveUser(fx.clerkId), fx.mainBranchId, id,
      { approvalId: (await prisma.heldDelivery.findUniqueOrThrow({ where: { id } })).executionApprovalId! });

    async function heldOverDelivery() {
      const poId = await issuedOrder([
        { productId: fx.productId, orderedQty: 50, unitCost: "10.00", taxPercent: 0 },
      ]);
      const batchNo = `HELD-${randomUUID().slice(0, 6)}`;
      const delivery = {
        purchaseOrderId: poId,
        receivedOn: today(),
        lines: [
          {
            productId: fx.productId,
            batchNo,
            expiryDate: expiry(),
            receivedQty: 55,
            costPrice: "10.00",
            sellingPrice: "15.00",
          },
        ],
      };
      const { held: row } = await held().hold(fx.tenantId, fx.mainBranchId, fx.clerkId, poId, {
        reasons: ["over_delivery"],
        detail: "55 arrived, 50 outstanding.",
        delivery,
      });
      return { poId, batchNo, delivery, heldId: row.id };
    }

    it("keeps the delivery as typed and touches no stock until it is accepted", async () => {
      const { batchNo, heldId } = await heldOverDelivery();
      expect(await prisma.batch.findFirst({ where: { tenantId: fx.tenantId, batchNo } })).toBeNull();
      const row = await prisma.heldDelivery.findUniqueOrThrow({ where: { id: heldId } });
      expect(row.status).toBe("awaiting_approval");
      expect((row.payload as { lines: Array<{ receivedQty: number }> }).lines[0]!.receivedQty).toBe(55);
    });

    it("approves without stock, then posts once with a receiving-only actor", async () => {
      const { batchNo, heldId } = await heldOverDelivery();
      const input = await approvalInput(heldId);
      await Promise.all([held().accept(liveUser(), fx.mainBranchId, heldId, input), held().accept(liveUser(), fx.mainBranchId, heldId, input)]);
      expect(await prisma.batch.findFirst({ where: { tenantId: fx.tenantId, batchNo } })).toBeNull();
      await Promise.all([post(heldId), post(heldId)]);
      const batch = await prisma.batch.findFirstOrThrow({ where: { tenantId: fx.tenantId, batchNo } });
      expect((await batchTotals(prisma, batch.id)).onHand).toBe(55);
      const row = await prisma.heldDelivery.findUniqueOrThrow({ where: { id: heldId } });
      expect(row.status).toBe("accepted"); expect(row.goodsReceiptId).not.toBeNull();
      expect(row.decidedBy).toBe(fx.managerId); expect(row.executedBy).toBe(fx.clerkId);
    });

    it("records a correction, and books what the approver accepted", async () => {
      const { batchNo, heldId, delivery } = await heldOverDelivery();
      const corrected = { ...delivery, lines: [{ ...delivery.lines[0]!, receivedQty: 52 }] };
      const input = await approvalInput(heldId);
      await held().prepare(liveUser(), fx.mainBranchId, heldId, { expectedVersion: input.expectedVersion, expectedDigest: input.expectedDigest, delivery: corrected });
      await approve(heldId);
      await post(heldId);
      const batch = await prisma.batch.findFirstOrThrow({ where: { tenantId: fx.tenantId, batchNo } });
      expect((await batchTotals(prisma, batch.id)).onHand).toBe(52);
      const row = await prisma.heldDelivery.findUniqueOrThrow({ where: { id: heldId } });
      expect(row.corrected).toBe(true);
      expect((row.payload as { lines: Array<{ receivedQty: number }> }).lines[0]!.receivedQty).toBe(55);
    });

    it("rejects without touching stock, and a rejected delivery can't then be accepted", async () => {
      const { batchNo, heldId } = await heldOverDelivery();
      await held().reject(fx.tenantId, fx.mainBranchId, fx.managerId, approver(), heldId, {
        reason: "Supplier sent the wrong pack size",
      });
      expect(await prisma.batch.findFirst({ where: { tenantId: fx.tenantId, batchNo } })).toBeNull();
      await expect(
        held().accept(liveUser(), fx.mainBranchId, heldId, { approvalId: randomUUID(), expectedVersion: 1, expectedDigest: "a".repeat(64) }),
      ).rejects.toThrow(/already been decided/);
      expect(notifications.notifyUser).toHaveBeenCalled();
    });

    it("refuses another delivery on the order while one waits for approval", async () => {
      const { poId } = await heldOverDelivery();
      await expect(
        purchasing().receiveGoods(fx.tenantId, fx.mainBranchId, fx.clerkId, receiver(), {
          purchaseOrderId: poId,
          receivedOn: today(),
          lines: [
            {
              productId: fx.productId,
              batchNo: `PAR-${randomUUID().slice(0, 6)}`,
              expiryDate: expiry(),
              receivedQty: 50,
              costPrice: "10.00",
              sellingPrice: "15.00",
            },
          ],
        }),
      ).rejects.toMatchObject({ response: { code: "DELIVERY_AWAITING_APPROVAL" } });
    });

    it("closes a held delivery whose order was closed meanwhile, instead of leaving it waiting", async () => {
      const { poId, heldId } = await heldOverDelivery();
      await prisma.purchaseOrder.update({ where: { id: poId }, data: { status: "short_closed" } });
      await expect(held().accept(liveUser(), fx.mainBranchId, heldId,
        { approvalId: randomUUID(), expectedVersion: 1, expectedDigest: "a".repeat(64) })).rejects.toThrow();
      const waiting = await held().list(fx.tenantId, fx.mainBranchId, { purchaseOrderId: poId, canViewCost: true });
      expect(waiting).toHaveLength(0);
      const row = await prisma.heldDelivery.findUniqueOrThrow({ where: { id: heldId } });
      expect(row.status).toBe("rejected");
      expect(row.decisionNote).toMatch(/before this delivery was accepted/);
    });

    it("requires live approval rights and leaves the request waiting on denial", async () => {
      const { heldId } = await heldOverDelivery();
      const input = await approvalInput(heldId);
      await expect(held().accept(liveUser(fx.clerkId), fx.mainBranchId, heldId, input)).rejects.toThrow();
      expect((await prisma.heldDelivery.findUniqueOrThrow({ where: { id: heldId } })).status).toBe("awaiting_approval");
    });
  });

  describe("send back with a question (phone Phase 2)", () => {
    it("returns the order to its raiser, keeps it from being issued, and approves it once resubmitted", async () => {
      const raised = await purchasing().createPurchaseOrder(fx.tenantId, fx.mainBranchId, fx.clerkId, {
        supplierId: fx.supplierId,
        submitForApproval: true,
        items: [{ productId: fx.productId, orderedQty: 30, unitCost: "21.00", taxPercent: 0 }],
      } as never);
      const seen = await purchasing().getPurchaseOrder(fx.tenantId, fx.mainBranchId, raised.id);

      await purchasing().sendBackPurchaseOrder(fx.tenantId, fx.mainBranchId, approver(), raised.id, {
        question: "Why 30 this week?",
        expectedUpdatedAt: seen.updatedAt.toISOString(),
      });
      const back = await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: raised.id } });
      expect(back.status).toBe("draft");
      expect(back.sentBackQuestion).toBe("Why 30 this week?");
      expect(back.sentBackBy).toBe(fx.managerId);
      expect(
        await prisma.auditEvent.count({
          where: { tenantId: fx.tenantId, entityId: raised.id, eventName: "purchase_order.sent_back" },
        }),
      ).toBe(1);

      // Not waiting any more: a second send back, or approving the old copy, is refused.
      await expect(
        purchasing().sendBackPurchaseOrder(fx.tenantId, fx.mainBranchId, approver(), raised.id, {
          question: "Again?",
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        purchasing().issuePurchaseOrder(fx.tenantId, fx.mainBranchId, fx.clerkId, raised.id),
      ).rejects.toThrow(/sent back with a question/);

      await purchasing().resubmitPurchaseOrder(fx.tenantId, fx.mainBranchId, fx.clerkId, raised.id, {
        answer: "Two weeks of stock for the clinic",
      });
      const again = await purchasing().getPurchaseOrder(fx.tenantId, fx.mainBranchId, raised.id, {
        insights: true,
      });
      expect(again.status).toBe("pending_approval");
      expect(again.sentBack).toMatchObject({
        question: "Why 30 this week?",
        answer: "Two weeks of stock for the clinic",
      });
      await purchasing().approvePurchaseOrder(fx.tenantId, fx.mainBranchId, approver(), raised.id, {
        expectedUpdatedAt: again.updatedAt.toISOString(),
      });
      expect(
        (await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: raised.id } })).status,
      ).toBe("issued");
    });
  });

  describe("decision details (phone Phase 2)", () => {
    it("shows the last price paid and this month's issued spend with the supplier", async () => {
      await issuedOrder([{ productId: fx.productId, orderedQty: 10, unitCost: "33.00", taxPercent: 0 }]);
      const before = await purchasing().getPurchaseOrder(fx.tenantId, fx.mainBranchId, (
        await purchasing().createPurchaseOrder(fx.tenantId, fx.mainBranchId, fx.clerkId, {
          supplierId: fx.supplierId,
          submitForApproval: true,
          items: [{ productId: fx.productId, orderedQty: 5, unitCost: "35.00", taxPercent: 0 }],
        } as never)
      ).id, { insights: true });
      expect(before.items[0]).toMatchObject({ lastPaid: { unitCost: "33.00" } });
      expect(Number(before.supplierSpendThisMonth?.amount)).toBeGreaterThanOrEqual(330);

      const hidden = await purchasing().getPurchaseOrder(fx.tenantId, fx.mainBranchId, before.id, {
        canViewCost: false,
        insights: true,
      });
      expect(hidden.items[0]).toMatchObject({ unitCost: null, lastPaid: null });
      expect(hidden.supplierSpendThisMonth).toBeNull();
    });
  });

  describe("document numbers", () => {
    it("gives two documents different numbers when a branch's first two are claimed at once", async () => {
      const branch = await prisma.branch.create({
        data: {
          tenantId: fx.tenantId,
          code: `SEQ-${randomUUID().slice(0, 4)}`,
          name: "Sequence branch",
          timezone: "Asia/Colombo",
        },
      });

      // The old read-then-insert let both transactions find no counter and both insert, so one
      // died on a unique violation with an error nobody could act on.
      const claims = await Promise.all(
        Array.from({ length: 5 }, () =>
          prisma.$transaction((tx) =>
            nextDocumentNumber(tx, fx.tenantId, branch.id, "grn", "GRN-"),
          ),
        ),
      );

      expect(new Set(claims).size).toBe(5);
      expect(claims).toContain("GRN-00001");
    });
  });
});
