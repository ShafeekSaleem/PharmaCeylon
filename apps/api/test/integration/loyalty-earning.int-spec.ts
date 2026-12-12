import { randomUUID } from "node:crypto";
import { LoyaltyTierChangeReason, PaymentMethod, StockMovementType, type LoyaltyTier } from "@prisma/client";
import { AuditService } from "../../src/audit/audit.service";
import { StockService } from "../../src/inventory/stock/stock.service";
import { LoyaltyEarningService } from "../../src/loyalty/loyalty-earning.service";
import { LoyaltyJobsService } from "../../src/loyalty/loyalty-jobs.service";
import { LoyaltyService } from "../../src/loyalty/loyalty.service";
import { TaxService } from "../../src/pricing/tax.service";
import { SalesService } from "../../src/sales/sales.service";
import { actor, createPrisma, createTenant, daysFromToday, type TenantFixture } from "./fixtures";

/**
 * C1 #397 phase 2: points on real sales. A member earns at checkout on the lines that earn, at
 * their tier's multiplier, less the credit share; a void takes everything back and refunds take
 * back their share, adding up to a full refund; tiers go up on the sale that crosses the line,
 * an upgrade is undone by a refund within 30 days, and the housekeeping expires points, ends
 * hand-set tiers and steps members down at most once a month.
 */
const prisma = createPrisma();
const audit = new AuditService(prisma as never);
const stock = new StockService();
const loyalty = new LoyaltyService(prisma as never);
const earning = new LoyaltyEarningService(loyalty);
const jobs = new LoyaltyJobsService(prisma as never, loyalty, earning);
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
let tiers: LoyaltyTier[];
const tier = (name: string) => tiers.find((t) => t.name === name)!;

async function stockedBatch(productId: string, qty = 500): Promise<string> {
  const batch = await prisma.batch.create({
    data: {
      tenantId: fx.tenantId,
      branchId: fx.mainBranchId,
      productId,
      batchNo: `L-${randomUUID().slice(0, 6)}`,
      expiryDate: daysFromToday(365),
      costPrice: "10.00",
      sellingPrice: "1000.00",
      supplierId: fx.supplierId,
    },
  });
  await prisma.$transaction((tx) =>
    stock.receive(
      tx,
      { tenantId: fx.tenantId, branchId: fx.mainBranchId, userId: fx.ownerId, referenceType: "adjustment", referenceId: randomUUID() },
      [{ productId, batchId: batch.id, qty, movementType: StockMovementType.opening_stock }],
    ),
  );
  return batch.id;
}

async function newMember(label: string, tierName = "Member") {
  const customer = await prisma.customer.create({
    data: { tenantId: fx.tenantId, fullName: `Member ${label}`, phone: `07${Math.floor(1e8 + Math.random() * 9e8)}` },
  });
  const member = await prisma.customerLoyalty.create({
    data: {
      tenantId: fx.tenantId,
      customerId: customer.id,
      enrolledBy: fx.ownerId,
      enrolledBranchId: fx.mainBranchId,
      consentText: "test consent",
      consentAt: new Date(),
      tierId: tier(tierName).id,
      tierSince: new Date(),
      tierHeldUntil: new Date(Date.now() + 365 * 86_400_000),
    },
  });
  return { customerId: customer.id, memberId: member.id };
}

type Line = { batchId: string; productId?: string; qty: number; unitPrice?: string };
function sell(customerId: string | undefined, lines: Line[], opts: { payments?: Array<{ method: PaymentMethod; amount: string }>; key?: string } = {}) {
  return sales.checkout(
    fx.tenantId,
    fx.mainBranchId,
    fx.ownerId,
    [],
    {
      customerId,
      items: lines.map((l) => ({ productId: l.productId ?? fx.productId, batchId: l.batchId, qty: l.qty, unitPrice: l.unitPrice ?? "1000.00" })),
      ...(opts.payments ? { payments: opts.payments } : {}),
    } as never,
    opts.key,
  );
}

const ownerAccess = actor("", "all", { canSelfApprove: true });
function refund(saleId: string, lines: Line[]) {
  return sales.refundSale(fx.tenantId, fx.mainBranchId, fx.ownerId, { ...ownerAccess, userId: fx.ownerId }, saleId, {
    reasonCode: "damaged",
    items: lines.map((l) => ({ productId: l.productId ?? fx.productId, batchId: l.batchId, qty: l.qty })),
  } as never);
}

async function state(memberId: string) {
  const member = await prisma.customerLoyalty.findUniqueOrThrow({ where: { id: memberId } });
  const ledger = await prisma.loyaltyLedgerEntry.aggregate({ where: { memberId }, _sum: { points: true } });
  return { balance: member.pointsBalance, ledger: ledger._sum.points ?? 0, tierId: member.tierId, member };
}

beforeAll(async () => {
  fx = await createTenant(prisma, "loyalty-earning");
  const rx = await prisma.product.create({
    data: { tenantId: fx.tenantId, sku: `OTC-${randomUUID().slice(0, 6)}`, name: "Cetirizine", rangeStatus: "RANGED", registrationNo: "REG-IT-1" },
  });
  otcProductId = rx.id;
  await prisma.$transaction((tx) => loyalty.ensureProgram(tx, fx.tenantId, fx.ownerId));
  tiers = await prisma.loyaltyTier.findMany({ where: { tenantId: fx.tenantId }, orderBy: { rank: "asc" } });
});
afterAll(async () => prisma.$disconnect());

describe("with the programme off", () => {
  it("earns nothing and records nothing", async () => {
    const batchId = await stockedBatch(fx.productId);
    const { customerId, memberId } = await newMember("off");
    const sale = await sell(customerId, [{ batchId, qty: 2 }]);
    expect(await prisma.loyaltySale.findUnique({ where: { saleId: sale!.id } })).toBeNull();
    expect((await state(memberId)).balance).toBe(0);
  });
});

describe("with the programme on", () => {
  let batchId: string;
  let otcBatchId: string;

  beforeAll(async () => {
    await prisma.loyaltyProgram.update({ where: { tenantId: fx.tenantId }, data: { enabled: true } });
    batchId = await stockedBatch(fx.productId);
    otcBatchId = await stockedBatch(otcProductId);
  });

  it("earns 1 point per LKR 100 on the lines that earn, once however often the sale is retried", async () => {
    // Switch OTC items off for this sale, to see a line that does not earn.
    await prisma.loyaltyProgram.update({ where: { tenantId: fx.tenantId }, data: { earnOtc: false } });
    const { customerId, memberId } = await newMember("earn");
    const key = randomUUID();
    const lines = [
      { batchId, qty: 3, unitPrice: "1050.00" }, // retail: 3,150 earns 31
      { batchId: otcBatchId, productId: otcProductId, qty: 1, unitPrice: "900.00" }, // OTC, switched off: nothing
    ];
    const sale = await sell(customerId, lines, { key });
    const again = await sell(customerId, lines, { key });
    await prisma.loyaltyProgram.update({ where: { tenantId: fx.tenantId }, data: { earnOtc: true } });
    expect(again!.id).toBe(sale!.id);

    const row = await prisma.loyaltySale.findUniqueOrThrow({ where: { saleId: sale!.id } });
    expect(row.eligibleAmount.toFixed(2)).toBe("3150.00");
    expect(row.earnedPoints).toBe(31);
    const s = await state(memberId);
    expect([s.balance, s.ledger]).toEqual([31, 31]);
    const lot = await prisma.loyaltyLedgerEntry.findFirstOrThrow({ where: { memberId, saleId: sale!.id } });
    expect(lot.dedupeKey).toBe(`earn:sale:${sale!.id}`);
    expect(lot.expiresAt!.getTime()).toBeGreaterThan(Date.now() + 360 * 86_400_000);
  });

  it("gives a walk-in or a customer who is not a member nothing", async () => {
    const customer = await prisma.customer.create({ data: { tenantId: fx.tenantId, fullName: "Not a member" } });
    const walkIn = await sell(undefined, [{ batchId, qty: 1 }]);
    const nonMember = await sell(customer.id, [{ batchId, qty: 1 }]);
    expect(await prisma.loyaltySale.count({ where: { saleId: { in: [walkIn!.id, nonMember!.id] } } })).toBe(0);
  });

  it("earns on the share paid now and leaves the credit share for when it is paid", async () => {
    const { customerId, memberId } = await newMember("credit");
    await prisma.customer.update({ where: { id: customerId }, data: { creditAllowed: true } });
    await sell(customerId, [{ batchId, qty: 3 }], {
      payments: [
        { method: PaymentMethod.cash, amount: "1000.00" },
        { method: PaymentMethod.credit, amount: "2000.00" },
      ],
    });
    expect((await state(memberId)).balance).toBe(10);
  });

  it("takes back points in proportion to each refund, adding up to everything on the last", async () => {
    const { customerId, memberId } = await newMember("refund");
    const sale = await sell(customerId, [{ batchId, qty: 3 }]); // 3,000: 30 points
    await refund(sale!.id, [{ batchId, qty: 1 }]);
    expect((await state(memberId)).balance).toBe(20);
    await refund(sale!.id, [{ batchId, qty: 2 }]);
    const s = await state(memberId);
    expect([s.balance, s.ledger]).toEqual([0, 0]);
    const row = await prisma.loyaltySale.findUniqueOrThrow({ where: { saleId: sale!.id } });
    expect([row.reversedPoints, row.counted]).toEqual([30, false]);
  });

  it("takes back every point on a void, leaving a debt when they were already spent", async () => {
    const { customerId, memberId } = await newMember("void");
    const sale = await sell(customerId, [{ batchId, qty: 2 }]); // 20 points
    await prisma.$transaction((tx) =>
      loyalty.post(tx, {
        tenantId: fx.tenantId,
        memberId,
        kind: "redeem",
        points: -15,
        dedupeKey: `redeem:test:${memberId}`,
        occurredAt: new Date(),
      }),
    );
    await sales.voidSale(fx.tenantId, fx.mainBranchId, fx.ownerId, [{ branchId: fx.mainBranchId, role: "owner" }] as never, sale!.id, "test");
    const s = await state(memberId);
    expect([s.balance, s.ledger]).toEqual([-15, -15]);
    expect((await prisma.loyaltySale.findUniqueOrThrow({ where: { saleId: sale!.id } })).counted).toBe(false);
  });

  it("moves a member up on the sale that crosses the line and earns at the new tier next time", async () => {
    const { customerId, memberId } = await newMember("upgrade");
    const big = await sell(customerId, [{ batchId, qty: 26 }]); // 26,000: over Silver's 25,000
    let s = await state(memberId);
    expect(s.tierId).toBe(tier("Silver").id);
    expect(s.member.qualifyingSpend.toFixed(2)).toBe("26000.00");
    const change = await prisma.customerTierChange.findFirstOrThrow({ where: { memberId }, orderBy: { createdAt: "desc" } });
    expect([change.reason, change.saleId, change.toTierId]).toEqual([LoyaltyTierChangeReason.upgrade, big!.id, tier("Silver").id]);
    // The crossing sale earned at Member (1x): 260. The next earns at Silver (1.25x): 10 base -> 12.
    await sell(customerId, [{ batchId, qty: 1 }]);
    s = await state(memberId);
    expect(s.balance).toBe(260 + 12);
  });

  it("undoes an upgrade when a refund within 30 days takes spend back under the line", async () => {
    const { customerId, memberId } = await newMember("undo");
    const big = await sell(customerId, [{ batchId, qty: 25 }]);
    expect((await state(memberId)).tierId).toBe(tier("Silver").id);
    await refund(big!.id, [{ batchId, qty: 1 }]);
    const s = await state(memberId);
    expect(s.tierId).toBe(tier("Member").id);
    const last = await prisma.customerTierChange.findFirstOrThrow({ where: { memberId }, orderBy: { createdAt: "desc" } });
    expect(last.reason).toBe(LoyaltyTierChangeReason.refund_undo);
  });

  it("steps a member down one tier when their hold ends, once a month, and ends a hand-set tier", async () => {
    const { memberId } = await newMember("downgrade", "Platinum");
    const { memberId: overridden } = await newMember("override");
    await prisma.customerLoyalty.update({
      where: { id: memberId },
      data: { tierHeldUntil: new Date(Date.UTC(2026, 0, 1)) },
    });
    await prisma.customerLoyalty.update({
      where: { id: overridden },
      data: { overrideTierId: tier("Gold").id, overrideUntil: new Date(Date.now() - 1000), overrideReason: "Trial", overrideBy: fx.ownerId },
    });

    const now = new Date();
    await jobs.runForTenant(fx.tenantId, now);
    expect((await state(memberId)).tierId).toBe(tier("Gold").id);
    await jobs.runForTenant(fx.tenantId, now);
    expect((await state(memberId)).tierId).toBe(tier("Gold").id); // once this month

    const nextMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 2));
    await jobs.runForTenant(fx.tenantId, nextMonth);
    expect((await state(memberId)).tierId).toBe(tier("Silver").id);

    const o = await state(overridden);
    expect([o.member.overrideTierId, o.member.overrideUntil]).toEqual([null, null]);
    const ended = await prisma.customerTierChange.findFirstOrThrow({ where: { memberId: overridden } });
    expect(ended.reason).toBe(LoyaltyTierChangeReason.override_ended);
  });

  it("expires points at their date in the housekeeping run", async () => {
    const { customerId, memberId } = await newMember("expiry");
    await sell(customerId, [{ batchId, qty: 1 }]); // 10 points, expiring in 12 months
    const later = new Date(Date.now() + 400 * 86_400_000);
    const summary = await jobs.run({ tenantId: fx.tenantId, now: later });
    expect(summary.expiredPoints).toBeGreaterThanOrEqual(10);
    const s = await state(memberId);
    expect([s.balance, s.ledger]).toEqual([0, 0]);
  });
});
