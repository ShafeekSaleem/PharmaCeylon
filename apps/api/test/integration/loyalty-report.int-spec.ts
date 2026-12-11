import { randomUUID } from "node:crypto";
import { LoyaltyLedgerKind, LoyaltyMemberStatus, LoyaltyTierChangeReason, StockMovementType, type LoyaltyTier } from "@prisma/client";
import { AuditService } from "../../src/audit/audit.service";
import { StockService } from "../../src/inventory/stock/stock.service";
import { LoyaltyEarningService } from "../../src/loyalty/loyalty-earning.service";
import { LoyaltyMembersService, reportMonths } from "../../src/loyalty/loyalty-members.service";
import { LoyaltyService } from "../../src/loyalty/loyalty.service";
import { TaxService } from "../../src/pricing/tax.service";
import { SalesService } from "../../src/sales/sales.service";
import { createPrisma, createTenant, daysFromToday, type TenantFixture } from "./fixtures";

/**
 * C1 #397 phase 6: Reports › Loyalty and the dashboard card read points by month, tier moves,
 * members' share of sales and basket, points by branch, lapsing members and points about to
 * expire, all for one tenant.
 */
const prisma = createPrisma();
const audit = new AuditService(prisma as never);
const stock = new StockService();
const loyalty = new LoyaltyService(prisma as never);
const earning = new LoyaltyEarningService(loyalty);
const members = new LoyaltyMembersService(prisma as never, loyalty, earning, audit);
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
let other: TenantFixture;
let batchId: string;
let tiers: LoyaltyTier[];
const tier = (name: string) => tiers.find((t) => t.name === name)!;
const DAY = 86_400_000;

async function member(name: string, tierName: string, enrolledDaysAgo = 1) {
  const customer = await prisma.customer.create({
    data: { tenantId: fx.tenantId, fullName: name, phone: `07${Math.floor(1e8 + Math.random() * 9e8)}` },
  });
  const enrolledAt = new Date(Date.now() - enrolledDaysAgo * DAY);
  const row = await prisma.customerLoyalty.create({
    data: {
      tenantId: fx.tenantId, customerId: customer.id, enrolledBy: fx.ownerId, enrolledBranchId: fx.mainBranchId,
      consentText: "test consent", consentAt: enrolledAt, enrolledAt, tierId: tier(tierName).id, tierSince: enrolledAt,
      tierHeldUntil: new Date(Date.now() + 365 * DAY),
    },
  });
  return { customerId: customer.id, memberId: row.id };
}

function sell(customerId: string | undefined, qty: number) {
  return sales.checkout(fx.tenantId, fx.mainBranchId, fx.ownerId, [], {
    customerId,
    items: [{ productId: fx.productId, batchId, qty, unitPrice: "1000.00" }],
  } as never, undefined);
}

function ledger(memberId: string, kind: LoyaltyLedgerKind, points: number, extra: Record<string, unknown> = {}) {
  return prisma.loyaltyLedgerEntry.create({
    data: { tenantId: fx.tenantId, memberId, kind, points, dedupeKey: `test:${randomUUID()}`, occurredAt: new Date(), ...extra },
  });
}

beforeAll(async () => {
  fx = await createTenant(prisma, "loyalty-report");
  other = await createTenant(prisma, "loyalty-report-other");
  await prisma.$transaction((tx) => loyalty.ensureProgram(tx, fx.tenantId, fx.ownerId));
  await prisma.loyaltyProgram.update({ where: { tenantId: fx.tenantId }, data: { enabled: true } });
  tiers = await prisma.loyaltyTier.findMany({ where: { tenantId: fx.tenantId }, orderBy: { rank: "asc" } });
  const batch = await prisma.batch.create({
    data: {
      tenantId: fx.tenantId, branchId: fx.mainBranchId, productId: fx.productId, batchNo: `R-${randomUUID().slice(0, 6)}`,
      expiryDate: daysFromToday(365), costPrice: "10.00", sellingPrice: "1000.00", supplierId: fx.supplierId,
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
});
afterAll(async () => prisma.$disconnect());

describe("the loyalty report's detail (C1 #397 phase 6)", () => {
  it("adds up members' sales, baskets, points, tier moves, lapsing members and expiring points", async () => {
    const gold = await member("Pradeep Herath", "Gold");
    const silver = await member("Fathima Rizwan", "Silver");
    // Joined 200 days ago and hasn't bought since: lapsing, counted at the branch they joined.
    const quiet = await member("Lahiru Peiris", "Member", 200);
    await sell(gold.customerId, 6); // 6,000
    await sell(silver.customerId, 2); // 2,000
    await sell(undefined, 1); // a walk-in, 1,000
    await sell(undefined, 3); // a walk-in, 3,000

    await ledger(gold.memberId, LoyaltyLedgerKind.redeem, -40, { branchId: fx.mainBranchId });
    await ledger(silver.memberId, LoyaltyLedgerKind.earn, 50, {
      remainingPoints: 50, expiresAt: new Date(Date.now() + 10 * DAY), branchId: fx.mainBranchId,
    });
    await prisma.customerTierChange.createMany({
      data: [
        { tenantId: fx.tenantId, memberId: gold.memberId, fromTierId: tier("Silver").id, toTierId: tier("Gold").id, reason: LoyaltyTierChangeReason.upgrade },
        { tenantId: fx.tenantId, memberId: silver.memberId, fromTierId: tier("Gold").id, toTierId: tier("Silver").id, reason: LoyaltyTierChangeReason.downgrade },
        { tenantId: fx.tenantId, memberId: quiet.memberId, fromTierId: null, toTierId: tier("Member").id, reason: LoyaltyTierChangeReason.enrolled },
      ],
    });

    const report = await members.report(fx.tenantId, {});

    expect(report.salesShare).toEqual({ allSales: "12000.00", memberSales: "8000.00" });
    expect(report.basketByTier).toEqual([
      { tier: null, walkIn: true, sales: 2, average: "2000.00" },
      expect.objectContaining({ tier: expect.objectContaining({ name: "Silver" }), sales: 1, average: "2000.00" }),
      expect.objectContaining({ tier: expect.objectContaining({ name: "Gold" }), sales: 1, average: "6000.00" }),
    ]);
    expect(report.tierMovements.up).toBe(1);
    expect(report.tierMovements.down).toBe(1);
    expect(report.tierMovements.items.map((m) => [m.customerName, m.direction])).toEqual(
      expect.arrayContaining([["Pradeep Herath", "up"], ["Fathima Rizwan", "down"]]),
    );
    expect(report.tierMovements.items).toHaveLength(2); // joining isn't a move
    expect(report.lapsing).toEqual({
      days: 90,
      total: 1,
      byBranch: [{ branch: expect.objectContaining({ id: fx.mainBranchId }), members: 1 }],
    });
    expect(report.expiringSoon).toEqual({ days: 30, members: 1, points: 50 });

    const thisMonth = report.byMonth.at(-1)!;
    expect(report.byMonth).toHaveLength(6);
    expect(thisMonth.used).toBe(40);
    expect(thisMonth.earned).toBe(report.points.earned);
    const main = report.byBranch.find((row) => row.branch?.id === fx.mainBranchId)!;
    expect(main.used).toBe(40);
    expect(main.earned).toBe(report.points.earned);
  });

  it("counts a member who left as neither lapsing nor expiring, and reads nothing from another tenant", async () => {
    const left = await member("Kumari Dias", "Gold", 200);
    await prisma.customerLoyalty.update({
      where: { id: left.memberId },
      data: { status: LoyaltyMemberStatus.left, leftAt: new Date(), leftBy: fx.ownerId },
    });
    await ledger(left.memberId, LoyaltyLedgerKind.earn, 70, { remainingPoints: 70, expiresAt: new Date(Date.now() + 5 * DAY) });
    const report = await members.report(fx.tenantId, {});
    expect(report.lapsing.total).toBe(1);
    expect(report.expiringSoon.members).toBe(1);

    const empty = await members.report(other.tenantId, {});
    expect(empty.salesShare).toEqual({ allSales: "0.00", memberSales: "0.00" });
    expect(empty.basketByTier).toEqual([{ tier: null, walkIn: true, sales: 0, average: "0.00" }]);
    expect(empty.lapsing.total).toBe(0);
    expect(empty.tierMovements.items).toEqual([]);
  });
});

describe("reportMonths", () => {
  it("gives the six months ending with the period, starting at the pharmacy's midnight", () => {
    const months = reportMonths("Asia/Colombo", new Date("2026-12-11T20:00:00Z"));
    expect(months.map((m) => m.key)).toEqual(["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
    expect(months[0]!.start.toISOString()).toBe("2026-06-30T18:30:00.000Z");
    expect(months.at(-1)!.end.toISOString()).toBe("2026-12-31T18:30:00.000Z");
    // Across a year end.
    expect(reportMonths("UTC", new Date("2027-02-01T00:00:00Z")).map((m) => m.key)).toEqual([
      "2026-08", "2026-09", "2026-10", "2026-11", "2026-12", "2027-01",
    ]);
  });
});
