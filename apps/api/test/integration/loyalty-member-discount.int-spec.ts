import { randomUUID } from "node:crypto";
import { LoyaltyMemberStatus, StockMovementType, type LoyaltyTier } from "@prisma/client";
import { AuditService } from "../../src/audit/audit.service";
import { StockService } from "../../src/inventory/stock/stock.service";
import { LoyaltyEarningService } from "../../src/loyalty/loyalty-earning.service";
import { LoyaltyService } from "../../src/loyalty/loyalty.service";
import { TaxService } from "../../src/pricing/tax.service";
import { PosService } from "../../src/sales/pos.service";
import { SaleReadService } from "../../src/sales/sale-read.service";
import { SalesService } from "../../src/sales/sales.service";
import { createPrisma, createTenant, daysFromToday, type TenantFixture } from "./fixtures";

/**
 * C1 #397 phase 5c: the member discount on retail items. The counter puts it on the line apart
 * from the cashier's own discount; checkout checks it against the member's tier in force, keeps
 * it out of the cashier's discount limit, and stores the two together on the line.
 */
const prisma = createPrisma();
const audit = new AuditService(prisma as never);
const stock = new StockService();
const loyalty = new LoyaltyService(prisma as never);
const earning = new LoyaltyEarningService(loyalty);
const sales = new SalesService(
  prisma as never,
  audit,
  new TaxService({ get: () => "0" } as never),
  {} as never,
  { assertCanSell: async () => undefined } as never,
  stock,
  undefined,
  undefined,
  undefined,
  undefined,
  undefined,
  earning,
);

let fx: TenantFixture;
let otcProductId: string;
let retailBatch: string;
let otcBatch: string;
let tiers: LoyaltyTier[];
const tier = (name: string) => tiers.find((t) => t.name === name)!;

async function stockedBatch(productId: string): Promise<string> {
  const batch = await prisma.batch.create({
    data: {
      tenantId: fx.tenantId, branchId: fx.mainBranchId, productId, batchNo: `D-${randomUUID().slice(0, 6)}`,
      expiryDate: daysFromToday(365), costPrice: "10.00", sellingPrice: "1050.00", supplierId: fx.supplierId,
    },
  });
  await prisma.$transaction((tx) =>
    stock.receive(
      tx,
      { tenantId: fx.tenantId, branchId: fx.mainBranchId, userId: fx.ownerId, referenceType: "adjustment", referenceId: randomUUID() },
      [{ productId, batchId: batch.id, qty: 500, movementType: StockMovementType.opening_stock }],
    ),
  );
  return batch.id;
}

async function member(tierName: string, status: LoyaltyMemberStatus = LoyaltyMemberStatus.active) {
  const customer = await prisma.customer.create({
    data: { tenantId: fx.tenantId, fullName: `Member ${tierName}`, phone: `07${Math.floor(1e8 + Math.random() * 9e8)}` },
  });
  await prisma.customerLoyalty.create({
    data: {
      tenantId: fx.tenantId, customerId: customer.id, status, enrolledBy: fx.ownerId, enrolledBranchId: fx.mainBranchId,
      consentText: "test consent", consentAt: new Date(), tierId: tier(tierName).id, tierSince: new Date(),
      tierHeldUntil: new Date(Date.now() + 365 * 86_400_000),
      ...(status === LoyaltyMemberStatus.left ? { leftAt: new Date(), leftBy: fx.ownerId } : {}),
    },
  });
  return customer.id;
}

type Line = { batchId: string; productId?: string; qty: number; discountAmount?: string; memberDiscountAmount?: string };
function sell(customerId: string | undefined, lines: Line[]) {
  return sales.checkout(fx.tenantId, fx.mainBranchId, fx.ownerId, [], {
    customerId,
    items: lines.map((l) => ({
      productId: l.productId ?? fx.productId, batchId: l.batchId, qty: l.qty, unitPrice: "1050.00",
      ...(l.discountAmount ? { discountAmount: l.discountAmount } : {}),
      ...(l.memberDiscountAmount ? { memberDiscountAmount: l.memberDiscountAmount } : {}),
    })),
  } as never, undefined);
}

async function refusal(run: Promise<unknown>) {
  try {
    await run;
  } catch (error) {
    return (error as { getResponse?: () => unknown }).getResponse?.() as { code?: string; message?: string };
  }
  throw new Error("expected the checkout to be refused");
}

beforeAll(async () => {
  fx = await createTenant(prisma, "loyalty-member-discount");
  const otc = await prisma.product.create({
    data: { tenantId: fx.tenantId, sku: `OTC-${randomUUID().slice(0, 6)}`, name: "Cetirizine", rangeStatus: "RANGED", registrationNo: "REG-IT-2" },
  });
  otcProductId = otc.id;
  await prisma.$transaction((tx) => loyalty.ensureProgram(tx, fx.tenantId, fx.ownerId));
  await prisma.loyaltyProgram.update({ where: { tenantId: fx.tenantId }, data: { enabled: true } });
  tiers = await prisma.loyaltyTier.findMany({ where: { tenantId: fx.tenantId }, orderBy: { rank: "asc" } });
  await prisma.loyaltyTier.update({ where: { id: tier("Gold").id }, data: { memberDiscountPercent: "5.00" } });
  // The cashier may give 1% on their own: the member discount is not theirs, so it isn't limited.
  await prisma.tenantSettings.upsert({
    where: { tenantId: fx.tenantId },
    create: { tenantId: fx.tenantId, posMaxDiscountPercent: 1 },
    update: { posMaxDiscountPercent: 1 },
  });
  retailBatch = await stockedBatch(fx.productId);
  otcBatch = await stockedBatch(otcProductId);
});
afterAll(async () => prisma.$disconnect());

describe("the member discount on retail items (C1 #397 phase 5c)", () => {
  it("takes the tier's percent off a member's retail line, outside the cashier's limit, and records it", async () => {
    const customerId = await member("Gold");
    const sale = await sell(customerId, [
      { batchId: retailBatch, qty: 2, memberDiscountAmount: "105.00" }, // 5% of 2,100
      { batchId: otcBatch, productId: otcProductId, qty: 1 }, // OTC: no member discount
    ]);
    expect(sale!.discountTotal.toFixed(2)).toBe("105.00");
    expect(sale!.grandTotal.toFixed(2)).toBe("3045.00");
    const items = await prisma.saleItem.findMany({ where: { saleId: sale!.id }, orderBy: { lineTotal: "desc" } });
    expect(items.map((i) => [i.discountAmount.toFixed(2), i.memberDiscountAmount.toFixed(2), i.lineTotal.toFixed(2)])).toEqual([
      ["105.00", "105.00", "1995.00"],
      ["0.00", "0.00", "1050.00"],
    ]);
    const event = await prisma.auditEvent.findFirstOrThrow({ where: { tenantId: fx.tenantId, eventName: "sale.member_discount", entityId: sale!.id } });
    expect(event.payload).toMatchObject({ customerId, tierName: "Gold", percent: "5.00", memberDiscountTotal: "105.00" });
    // Points are earned on what the member paid for the line.
    const earned = await prisma.loyaltySale.findUniqueOrThrow({ where: { saleId: sale!.id } });
    expect(earned.eligibleAmount.toFixed(2)).toBe("3045.00");
  });

  it("never takes more than the cashier's own discount left of the line", async () => {
    const customerId = await member("Gold");
    // A manager-free 1% (21.00) first; 5% of the line then fits.
    const sale = await sell(customerId, [{ batchId: retailBatch, qty: 2, discountAmount: "21.00", memberDiscountAmount: "105.00" }]);
    const [item] = await prisma.saleItem.findMany({ where: { saleId: sale!.id } });
    expect(item!.discountAmount.toFixed(2)).toBe("126.00");
    // The member's part is kept apart within it, for the receipt (phase 6).
    expect(item!.memberDiscountAmount.toFixed(2)).toBe("105.00");
  });

  it("refuses an amount the tier doesn't give, a non-retail line, a sale with no member and a tier at 0%", async () => {
    const gold = await member("Gold");
    const silver = await member("Silver"); // 0% until the owner sets it
    const left = await member("Gold", LoyaltyMemberStatus.left);
    const cases: Array<[string | undefined, Line[]]> = [
      [gold, [{ batchId: retailBatch, qty: 2, memberDiscountAmount: "110.00" }]],
      [gold, [{ batchId: otcBatch, productId: otcProductId, qty: 2, memberDiscountAmount: "105.00" }]],
      [undefined, [{ batchId: retailBatch, qty: 2, memberDiscountAmount: "105.00" }]],
      [silver, [{ batchId: retailBatch, qty: 2, memberDiscountAmount: "105.00" }]],
      [left, [{ batchId: retailBatch, qty: 2, memberDiscountAmount: "105.00" }]],
    ];
    for (const [customerId, lines] of cases) {
      expect((await refusal(sell(customerId, lines)))?.code).toBe("LOYALTY_MEMBER_DISCOUNT");
    }
    expect(await prisma.sale.count({ where: { tenantId: fx.tenantId, customerId: { in: [silver, left] } } })).toBe(0);
  });

  it("gives nothing while the programme is off", async () => {
    const customerId = await member("Gold");
    await prisma.loyaltyProgram.update({ where: { tenantId: fx.tenantId }, data: { enabled: false } });
    try {
      const refused = await refusal(sell(customerId, [{ batchId: retailBatch, qty: 2, memberDiscountAmount: "105.00" }]));
      expect(refused?.code).toBe("LOYALTY_MEMBER_DISCOUNT");
    } finally {
      await prisma.loyaltyProgram.update({ where: { tenantId: fx.tenantId }, data: { enabled: true } });
    }
  });

  it("tells the counter which catalog items are retail", async () => {
    const pos = new PosService(
      prisma as never,
      new TaxService({ get: () => "0" } as never),
      { primaryCommercialCategoryByProductIds: async () => new Map() } as never,
    );
    const catalog = await pos.catalog(fx.tenantId, fx.mainBranchId, { canViewCost: false });
    const classOf = (id: string) => catalog.products.find((p: { id: string }) => p.id === id)?.loyaltyClass;
    expect(classOf(fx.productId)).toBe("retail");
    expect(classOf(otcProductId)).toBe("otc");
  });
});

describe("the receipt's rewards box (C1 #397 phase 6)", () => {
  const receiptSetting = (on: boolean) =>
    prisma.tenantSettings.update({ where: { tenantId: fx.tenantId }, data: { receiptShowLoyaltyPoints: on } });
  afterEach(() => receiptSetting(false));

  it("comes back with a member's sale only when the pharmacy prints points", async () => {
    const customerId = await member("Gold");
    const quiet = (await sell(customerId, [{ batchId: retailBatch, qty: 1 }])) as Record<string, unknown>;
    expect("loyaltyReceipt" in quiet).toBe(false);

    await receiptSetting(true);
    const sale = (await sell(customerId, [{ batchId: retailBatch, qty: 2, memberDiscountAmount: "105.00" }])) as {
      id: string;
      loyaltyReceipt?: unknown;
    };
    const earned = await prisma.loyaltySale.findUniqueOrThrow({ where: { saleId: sale.id } });
    const memberRow = await prisma.customerLoyalty.findFirstOrThrow({ where: { customerId } });
    const phone = (await prisma.customer.findUniqueOrThrow({ where: { id: customerId } })).phone!;
    expect(earned.earnedPoints).toBeGreaterThan(0);
    expect(sale.loyaltyReceipt).toEqual({
      tierName: "Gold",
      discountTierName: "Gold",
      pointsUsed: 0,
      pointsEarned: earned.earnedPoints,
      balance: memberRow.pointsBalance,
      mobile: `${phone.slice(0, 3)}***${phone.slice(-4)}`,
    });

    // Looked up again for a reprint, the sale brings the same box, with the balance as it is now.
    const reads = new SaleReadService(prisma as never, {} as never, earning);
    const { invoiceNo } = await prisma.sale.findUniqueOrThrow({ where: { id: sale.id } });
    const again = (await reads.findByInvoice(fx.tenantId, fx.mainBranchId, invoiceNo)) as { loyaltyReceipt?: unknown };
    expect(again.loyaltyReceipt).toEqual(sale.loyaltyReceipt);
    await receiptSetting(false);
    expect("loyaltyReceipt" in (await reads.findByInvoice(fx.tenantId, fx.mainBranchId, invoiceNo))).toBe(false);
  });

  it("keeps the discount's own tier after a move up, and nets out points taken back", async () => {
    const customerId = await member("Gold");
    await receiptSetting(true);
    const sale = (await sell(customerId, [{ batchId: retailBatch, qty: 2, memberDiscountAmount: "105.00" }])) as { id: string };
    await prisma.customerLoyalty.updateMany({ where: { customerId }, data: { tierId: tier("Platinum").id } });
    expect(await earning.receiptFor(prisma as never, fx.tenantId, sale.id)).toMatchObject({
      tierName: "Platinum",
      discountTierName: "Gold",
    });
    await prisma.$transaction((tx) =>
      earning.takeBackForVoid(tx, { tenantId: fx.tenantId, saleId: sale.id, actorUserId: fx.ownerId }),
    );
    expect(await earning.receiptFor(prisma as never, fx.tenantId, sale.id)).toMatchObject({ pointsEarned: 0 });
    // A sale that took no member discount names no tier for one.
    const plain = (await sell(customerId, [{ batchId: otcBatch, productId: otcProductId, qty: 1 }])) as { loyaltyReceipt?: unknown };
    expect(plain.loyaltyReceipt).toMatchObject({ discountTierName: null });
  });

  it("is left off for a walk-in and while the programme is off", async () => {
    await receiptSetting(true);
    const walkIn = (await sell(undefined, [{ batchId: retailBatch, qty: 1 }])) as Record<string, unknown>;
    expect("loyaltyReceipt" in walkIn).toBe(false);
    const customerId = await member("Gold");
    await prisma.loyaltyProgram.update({ where: { tenantId: fx.tenantId }, data: { enabled: false } });
    try {
      const sale = (await sell(customerId, [{ batchId: retailBatch, qty: 1 }])) as Record<string, unknown>;
      expect("loyaltyReceipt" in sale).toBe(false);
    } finally {
      await prisma.loyaltyProgram.update({ where: { tenantId: fx.tenantId }, data: { enabled: true } });
    }
  });
});
