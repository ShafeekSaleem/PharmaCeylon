import { randomUUID } from "node:crypto";
import { PaymentMethod, StockMovementType, type LoyaltyTier } from "@prisma/client";
import { AuditService } from "../../src/audit/audit.service";
import { CustomerPaymentsService } from "../../src/customers/customer-payments.service";
import { StockService } from "../../src/inventory/stock/stock.service";
import { LoyaltyEarningService } from "../../src/loyalty/loyalty-earning.service";
import { pointsForSpend } from "../../src/loyalty/loyalty-math";
import { LoyaltyService } from "../../src/loyalty/loyalty.service";
import { TaxService } from "../../src/pricing/tax.service";
import { SalesService } from "../../src/sales/sales.service";
import { actor, createPrisma, createTenant, daysFromToday, type TenantFixture } from "./fixtures";

/**
 * C1 #397: a member's credit share earns when it is paid. A credit sale earns nothing for its
 * credit share at the till; the payment that finishes paying it earns at the multiplier of the
 * tier held at the sale, dated and expiring from the payment day; a part payment earns nothing;
 * reversing a payment the sale rests on takes those points back, and paying again earns again;
 * a share refunded before payment never earns.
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
const payments = new CustomerPaymentsService(prisma as never, audit, {} as never, earning);

let fx: TenantFixture;
let batchId: string;
let tiers: LoyaltyTier[];
const tier = (name: string) => tiers.find((t) => t.name === name)!;

async function newMember(label: string, tierName = "Member") {
  const customer = await prisma.customer.create({
    data: {
      tenantId: fx.tenantId,
      fullName: `Paid credit ${label}`,
      phone: `07${Math.floor(1e8 + Math.random() * 9e8)}`,
      creditAllowed: true,
    },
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

/** `qty` units at LKR 1,000, all on credit. */
function onCredit(customerId: string, qty: number) {
  const amount = (qty * 1000).toFixed(2);
  return sales.checkout(fx.tenantId, fx.mainBranchId, fx.ownerId, [], {
    customerId,
    items: [{ productId: fx.productId, batchId, qty, unitPrice: "1000.00" }],
    payments: [{ method: PaymentMethod.credit, amount }],
  } as never, undefined);
}

const pay = (customerId: string, amount: string) =>
  payments.record(fx.tenantId, fx.mainBranchId, fx.ownerId, customerId, {
    amount,
    method: "cash",
    requestId: randomUUID(),
  } as never);
const reverse = (customerId: string, paymentId: string) =>
  payments.void(fx.tenantId, fx.mainBranchId, fx.ownerId, customerId, paymentId, { reason: "Entered twice" } as never);

const ownerAccess = actor("", "all", { canSelfApprove: true });
function refund(saleId: string, qty: number) {
  return sales.refundSale(fx.tenantId, fx.mainBranchId, fx.ownerId, { ...ownerAccess, userId: fx.ownerId }, saleId, {
    reasonCode: "damaged",
    items: [{ productId: fx.productId, batchId, qty }],
  } as never);
}

async function balance(memberId: string) {
  const member = await prisma.customerLoyalty.findUniqueOrThrow({ where: { id: memberId } });
  const ledger = await prisma.loyaltyLedgerEntry.aggregate({ where: { memberId }, _sum: { points: true } });
  // The balance always matches the ledger.
  expect(member.pointsBalance).toBe(ledger._sum.points ?? 0);
  return member.pointsBalance;
}

beforeAll(async () => {
  fx = await createTenant(prisma, "loyalty-paid-credit");
  const batch = await prisma.batch.create({
    data: {
      tenantId: fx.tenantId,
      branchId: fx.mainBranchId,
      productId: fx.productId,
      batchNo: `PC-${randomUUID().slice(0, 6)}`,
      expiryDate: daysFromToday(365),
      costPrice: "10.00",
      sellingPrice: "1000.00",
      supplierId: fx.supplierId,
    },
  });
  batchId = batch.id;
  await prisma.$transaction((tx) =>
    stock.receive(
      tx,
      { tenantId: fx.tenantId, branchId: fx.mainBranchId, userId: fx.ownerId, referenceType: "adjustment", referenceId: randomUUID() },
      [{ productId: fx.productId, batchId, qty: 500, movementType: StockMovementType.opening_stock }],
    ),
  );
  await prisma.$transaction((tx) => loyalty.ensureProgram(tx, fx.tenantId, fx.ownerId));
  await prisma.loyaltyProgram.update({ where: { tenantId: fx.tenantId }, data: { enabled: true } });
  tiers = await prisma.loyaltyTier.findMany({ where: { tenantId: fx.tenantId }, orderBy: { rank: "asc" } });
});
afterAll(async () => prisma.$disconnect());

describe("a member's credit sale", () => {
  it("earns nothing at the till, then earns in full when paid, at the multiplier held at the sale", async () => {
    const higher = tiers.find((t) => Number(t.earnMultiplier) > 1)!;
    const { customerId, memberId } = await newMember("paid", higher.name);
    const sale = await onCredit(customerId, 3);
    expect(await balance(memberId)).toBe(0);

    // A later move down a tier doesn't change what the sale earns.
    await prisma.customerLoyalty.update({ where: { id: memberId }, data: { tierId: tier("Member").id } });
    const program = await prisma.loyaltyProgram.findUniqueOrThrow({ where: { tenantId: fx.tenantId } });
    const expected = pointsForSpend("3000.00", program, higher.earnMultiplier);
    expect(expected).toBeGreaterThan(30);

    const result = await pay(customerId, "3000.00");
    expect(result.settledSaleIds).toEqual([sale!.id]);
    expect(await balance(memberId)).toBe(expected);

    const lot = await prisma.loyaltyLedgerEntry.findFirstOrThrow({
      where: { memberId, dedupeKey: `earn:credit:${sale!.id}:${result.payment.id}` },
    });
    expect(lot.kind).toBe("earn");
    expect(lot.sourceId).toBe(result.payment.id);
    expect(lot.saleId).toBe(sale!.id);
    expect(Math.abs(lot.occurredAt.getTime() - Date.now())).toBeLessThan(60_000);
    expect(lot.expiresAt!.getTime()).toBeGreaterThan(Date.now() + 360 * 86_400_000);
    const row = await prisma.loyaltySale.findUniqueOrThrow({ where: { saleId: sale!.id } });
    expect([row.earningAmount.toFixed(2), row.earnedPoints]).toEqual(["3000.00", expected]);
  });

  it("earns nothing on a part payment, only on the payment that finishes paying the sale", async () => {
    const { customerId, memberId } = await newMember("part");
    await onCredit(customerId, 2);
    await pay(customerId, "500.00");
    expect(await balance(memberId)).toBe(0);
    await pay(customerId, "1500.00");
    expect(await balance(memberId)).toBe(20);
  });

  it("gives the points back when the payment is reversed, and earns them again when paid again", async () => {
    const { customerId, memberId } = await newMember("reverse");
    const sale = await onCredit(customerId, 2);
    const first = await pay(customerId, "2000.00");
    expect(await balance(memberId)).toBe(20);

    await reverse(customerId, first.payment.id);
    expect(await balance(memberId)).toBe(0);
    const back = await prisma.loyaltyLedgerEntry.findFirstOrThrow({
      where: { memberId, dedupeKey: `earn_reversal:credit:${sale!.id}:${first.payment.id}` },
    });
    expect([back.points, back.sourceId]).toEqual([-20, first.payment.id]);
    const row = await prisma.loyaltySale.findUniqueOrThrow({ where: { saleId: sale!.id } });
    expect([row.earningAmount.toFixed(2), row.earnedPoints, row.reversedPoints]).toEqual(["0.00", 0, 0]);

    await pay(customerId, "2000.00");
    expect(await balance(memberId)).toBe(20);
  });

  it("takes the points back when an earlier part payment is reversed and the sale is owed again", async () => {
    const { customerId, memberId } = await newMember("earlier part");
    await onCredit(customerId, 2);
    const part = await pay(customerId, "500.00");
    await pay(customerId, "1500.00");
    expect(await balance(memberId)).toBe(20);

    await reverse(customerId, part.payment.id);
    expect(await balance(memberId)).toBe(0);
    await pay(customerId, "500.00");
    expect(await balance(memberId)).toBe(20);
  });

  it("never earns on a share refunded before the sale was paid", async () => {
    const { customerId, memberId } = await newMember("refunded first");
    const sale = await onCredit(customerId, 3);
    await refund(sale!.id, 1);
    const result = await pay(customerId, "2000.00");
    expect(result.settledSaleIds).toEqual([sale!.id]);
    expect(await balance(memberId)).toBe(20);
    const row = await prisma.loyaltySale.findUniqueOrThrow({ where: { saleId: sale!.id } });
    expect([row.earnedPoints, row.reversedPoints]).toEqual([30, 10]);

    // The rest coming back takes back what is left, as for any refund.
    await refund(sale!.id, 2);
    expect(await balance(memberId)).toBe(0);
  });

  it("earns nothing when credit didn't wait for payment", async () => {
    await prisma.loyaltyProgram.update({ where: { tenantId: fx.tenantId }, data: { creditEarnsWhenPaid: false } });
    try {
      const { customerId, memberId } = await newMember("no wait");
      await onCredit(customerId, 2);
      expect(await balance(memberId)).toBe(20);
      await pay(customerId, "2000.00");
      expect(await balance(memberId)).toBe(20);
    } finally {
      await prisma.loyaltyProgram.update({ where: { tenantId: fx.tenantId }, data: { creditEarnsWhenPaid: true } });
    }
  });
});
