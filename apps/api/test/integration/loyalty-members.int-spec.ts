import { randomUUID } from "node:crypto";
import { LoyaltyLedgerKind, LoyaltyTierChangeReason, RoleName, StockMovementType } from "@prisma/client";
import {
  LOYALTY_CLOSE_SHARE,
  LOYALTY_CLOSE_VISITS,
  LOYALTY_CONSENT_TEXT,
  LOYALTY_DIRECTORY_CLOSE,
  LOYALTY_DIRECTORY_EXPIRING,
  LOYALTY_DIRECTORY_LAPSING,
  LOYALTY_LAPSING_DAYS,
} from "@pharmaceylon/shared";
import { AuditService } from "../../src/audit/audit.service";
import { CustomersService } from "../../src/customers/customers.service";
import { StockService } from "../../src/inventory/stock/stock.service";
import { LoyaltyEarningService } from "../../src/loyalty/loyalty-earning.service";
import { LoyaltyMembersService } from "../../src/loyalty/loyalty-members.service";
import { LoyaltyService } from "../../src/loyalty/loyalty.service";
import { TaxService } from "../../src/pricing/tax.service";
import { SalesService } from "../../src/sales/sales.service";
import type { RequestUser } from "../../src/security/interfaces/authenticated-request.interface";
import { actor, createPrisma, createTenant, daysFromToday, type TenantFixture } from "./fixtures";

/**
 * C1 #397 phase 3: membership, settings and the report through LoyaltyMembersService. Joining
 * needs the current consent wording and a mobile number, and counts the last 12 months of sales
 * toward the starting tier without back-dating points; leaving ends points and tier; only the
 * owner sets a tier by hand; adjustments can't take a balance below zero and retry safely.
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
let batchId: string;
let owner: RequestUser;
let manager: RequestUser;

const user = (userId: string, role: RoleName): RequestUser => ({
  userId,
  tenantId: fx.tenantId,
  email: `${role}@example.test`,
  fullName: role,
  branchRoles: [{ branchId: fx.mainBranchId, role }],
  authMethod: "cookie",
});

async function customer(label: string, phone: string | null = `07${Math.floor(1e8 + Math.random() * 9e8)}`) {
  return prisma.customer.create({ data: { tenantId: fx.tenantId, fullName: `Customer ${label}`, phone } });
}

function sell(customerId: string, qty: number) {
  return sales.checkout(fx.tenantId, fx.mainBranchId, fx.ownerId, [], {
    customerId,
    items: [{ productId: fx.productId, batchId, qty, unitPrice: "1000.00" }],
  } as never, undefined);
}

const ownerAccess = actor("", "all", { canSelfApprove: true });

async function settingsInput(overrides: Record<string, unknown> = {}) {
  const current = await members.getSettings(fx.tenantId);
  return {
    enabled: current.enabled,
    pointsPerSpendUnit: current.pointsPerSpendUnit,
    spendUnit: Number(current.spendUnit),
    pointValue: Number(current.pointValue),
    expiryMonths: current.expiryMonths,
    minRedeemPoints: current.minRedeemPoints,
    maxRedeemPercent: current.maxRedeemPercent,
    earnRetail: current.earnRetail,
    earnOtc: current.earnOtc,
    earnPrescriptionOnly: current.earnPrescriptionOnly,
    earnControlled: current.earnControlled,
    creditEarnsWhenPaid: current.creditEarnsWhenPaid,
    smsCodeLength: current.smsCodeLength,
    smsCodeTtlSeconds: current.smsCodeTtlSeconds,
    smsCodeMaxAttempts: current.smsCodeMaxAttempts,
    tiers: current.tiers.map((tier) => ({
      name: tier.name,
      qualifyingSpend: Number(tier.qualifyingSpend),
      minVisits: tier.minVisits,
      earnMultiplier: Number(tier.earnMultiplier),
      memberDiscountPercent: Number(tier.memberDiscountPercent),
      freeDelivery: tier.freeDelivery,
      priority: tier.priority,
    })),
    ...overrides,
  };
}

beforeAll(async () => {
  fx = await createTenant(prisma, "loyalty-members");
  owner = user(fx.ownerId, RoleName.owner);
  manager = user(fx.managerId, RoleName.manager);
  const batch = await prisma.batch.create({
    data: {
      tenantId: fx.tenantId,
      branchId: fx.mainBranchId,
      productId: fx.productId,
      batchNo: `M-${randomUUID().slice(0, 6)}`,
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
      [{ productId: fx.productId, batchId, qty: 1000, movementType: StockMovementType.opening_stock }],
    ),
  );
});
afterAll(async () => prisma.$disconnect());

describe("settings", () => {
  it("shows the starting values before anyone saves them, with the programme off", async () => {
    const settings = await members.getSettings(fx.tenantId);
    expect(settings.enabled).toBe(false);
    expect(settings.tiers.map((t) => t.name)).toEqual(["Member", "Silver", "Gold", "Platinum"]);
    expect(settings.consentText).toBe(LOYALTY_CONSENT_TEXT);
    expect(settings.updatedAt).toBeNull();
  });

  it("refuses to join while the programme is off", async () => {
    const c = await customer("off");
    await expect(members.enrol(manager, c.id, { consentText: LOYALTY_CONSENT_TEXT })).rejects.toMatchObject({
      response: { code: "LOYALTY_PROGRAM_OFF" },
    });
  });

  it("refuses tiers out of order, and saves valid ones with an audit event", async () => {
    const bad = await settingsInput();
    bad.tiers[2]!.qualifyingSpend = 10_000; // Gold below Silver
    await expect(members.saveSettings(manager, bad as never)).rejects.toMatchObject({
      response: { code: "LOYALTY_TIERS_INVALID" },
    });

    const good = await settingsInput({ enabled: true });
    good.tiers[2]!.memberDiscountPercent = 5;
    const saved = await members.saveSettings(manager, good as never);
    expect(saved.enabled).toBe(true);
    expect(saved.tiers[2]).toMatchObject({ name: "Gold", memberDiscountPercent: "5.00" });
    expect(saved.updatedAt).not.toBeNull();
    const events = await prisma.auditEvent.count({ where: { tenantId: fx.tenantId, eventName: "loyalty.settings.updated" } });
    expect(events).toBe(1);
  });

  it("adds a tier on top and removes it again while nobody has held it", async () => {
    const five = await settingsInput();
    five.tiers.push({ ...five.tiers[3]!, name: "Diamond", qualifyingSpend: 500_000, minVisits: 10 });
    expect((await members.saveSettings(owner, five as never)).tiers).toHaveLength(5);
    const four = await settingsInput();
    four.tiers.pop();
    expect((await members.saveSettings(owner, four as never)).tiers.map((t) => t.name)).toEqual([
      "Member",
      "Silver",
      "Gold",
      "Platinum",
    ]);
  });
});

describe("joining", () => {
  it("needs the current wording and a mobile number", async () => {
    const withPhone = await customer("wording");
    await expect(members.enrol(manager, withPhone.id, { consentText: "I agree" })).rejects.toMatchObject({
      response: { code: "LOYALTY_CONSENT_MISMATCH" },
    });
    const noPhone = await customer("no-phone", null);
    await expect(members.enrol(manager, noPhone.id, { consentText: LOYALTY_CONSENT_TEXT })).rejects.toMatchObject({
      response: { code: "LOYALTY_MOBILE_REQUIRED" },
    });
    const view = await members.forCustomer(fx.tenantId, noPhone.id);
    expect(view).toMatchObject({ programEnabled: true, hasMobile: false, member: null });
    // The counter reads the redemption rules from the same call; no SMS provider is set up here.
    expect(view.program).toMatchObject({
      pointValue: expect.stringMatching(/^\d+\.\d{2}$/),
      minRedeemPoints: expect.any(Number),
      maxRedeemPercent: expect.any(Number),
      smsReady: false,
      codeLength: expect.any(Number),
      codeMinutes: expect.any(Number),
      pointsPerSpendUnit: expect.any(Number),
      spendUnit: expect.stringMatching(/^\d+\.\d{2}$/),
    });
    // The counter tells a new member what each tier gets, lowest first.
    expect(view.program?.tiers?.[0]).toMatchObject({ name: "Member", rank: 0, freeDelivery: false });
    expect(view.program?.tiers?.map((t) => t.rank)).toEqual([...view.program!.tiers!.map((t) => t.rank)].sort((a, b) => a - b));
  });

  it("counts the last 12 months of sales toward the starting tier without back-dating points", async () => {
    const c = await customer("history");
    // Two visits worth 30,000: Silver needs 25,000.
    const first = await sell(c.id, 20);
    await sell(c.id, 10);
    await prisma.sale.update({ where: { id: first!.id }, data: { soldAt: daysFromToday(-40) } });
    // A sale from 13 months ago doesn't count.
    const old = await sell(c.id, 50);
    await prisma.sale.update({ where: { id: old!.id }, data: { soldAt: daysFromToday(-400) } });

    const joined = await members.enrol(manager, c.id, { consentText: LOYALTY_CONSENT_TEXT, branchId: fx.mainBranchId });
    expect(joined.status).toBe("active");
    expect(joined.tier?.name).toBe("Silver");
    expect(joined.pointsBalance).toBe(0);
    expect(joined.qualifyingSpend).toBe("30000.00");
    expect(joined.qualifyingVisits).toBe(2);
    expect(joined.averageBasket).toBe("15000.00");
    expect(joined.nextTier).toMatchObject({ tier: { name: "Gold" }, spendLeft: "45000.00", visitsLeft: 2 });
    expect(joined.perks).toMatchObject({ earnMultiplier: "1.25", freeDelivery: false });

    const change = await prisma.customerTierChange.findFirstOrThrow({ where: { memberId: joined.memberId } });
    expect(change.reason).toBe(LoyaltyTierChangeReason.enrolled);
    expect(await prisma.loyaltyLedgerEntry.count({ where: { memberId: joined.memberId } })).toBe(0);

    // The next sale earns at Silver: 10,000 → 100 points × 1.25.
    await sell(c.id, 10);
    const after = await members.forCustomer(fx.tenantId, c.id);
    expect(after.member?.pointsBalance).toBe(125);
    expect(after.member?.expiringSoon).toBeNull();

    await expect(members.enrol(manager, c.id, { consentText: LOYALTY_CONSENT_TEXT })).rejects.toMatchObject({
      response: { code: "LOYALTY_ALREADY_MEMBER" },
    });
  });

  it("takes an earlier refund off the past spend", async () => {
    const c = await customer("refunded");
    const sale = await sell(c.id, 30);
    await sales.refundSale(fx.tenantId, fx.mainBranchId, fx.ownerId, { ...ownerAccess, userId: fx.ownerId }, sale!.id, {
      reasonCode: "damaged",
      items: [{ productId: fx.productId, batchId, qty: 10 }],
    } as never);
    const joined = await members.enrol(manager, c.id, { consentText: LOYALTY_CONSENT_TEXT });
    expect(joined.qualifyingSpend).toBe("20000.00");
    expect(joined.tier?.name).toBe("Member");
  });
});

describe("points and tiers by hand", () => {
  let customerId: string;
  let memberId: string;

  beforeAll(async () => {
    const c = await customer("hand");
    customerId = c.id;
    memberId = (await members.enrol(manager, customerId, { consentText: LOYALTY_CONSENT_TEXT })).memberId;
  });

  it("adds points that expire like earned ones, and retries safely", async () => {
    const requestId = randomUUID();
    const first = await members.adjust(manager, customerId, { points: 300, reason: "Goodwill for a late order", requestId });
    const again = await members.adjust(manager, customerId, { points: 300, reason: "Goodwill for a late order", requestId });
    expect(first.replayed).toBe(false);
    expect(again.replayed).toBe(true);
    expect(again.member.pointsBalance).toBe(300);
    expect(again.member.pointsValue).toBe("300.00");
    const lot = await prisma.loyaltyLedgerEntry.findFirstOrThrow({ where: { memberId, kind: LoyaltyLedgerKind.adjust } });
    expect(lot.expiresAt).not.toBeNull();
    expect(await prisma.auditEvent.count({ where: { entityId: memberId, eventName: "loyalty.points.adjusted" } })).toBe(1);
  });

  it("needs a key so a retry can't add points twice, and takes it from the Idempotency-Key header", async () => {
    await expect(members.adjust(manager, customerId, { points: 5, reason: "No key sent" })).rejects.toMatchObject({
      response: { code: "LOYALTY_REQUEST_ID_REQUIRED" },
    });
    const key = randomUUID();
    await expect(
      members.adjust(manager, customerId, { points: 5, reason: "Two keys", requestId: randomUUID() }, new Date(), key),
    ).rejects.toMatchObject({ response: { code: "LOYALTY_REQUEST_ID_INVALID" } });
    const first = await members.adjust(manager, customerId, { points: 5, reason: "Header key" }, new Date(), key);
    const again = await members.adjust(manager, customerId, { points: 5, reason: "Header key" }, new Date(), key);
    expect(first.replayed).toBe(false);
    expect(again.replayed).toBe(true);
    expect(again.member.pointsBalance).toBe(305);
    const undo = await members.adjust(manager, customerId, { points: -5, reason: "Undo header key", requestId: randomUUID() });
    expect(undo.member.pointsBalance).toBe(300);
  });

  it("refuses the same key for a different correction instead of returning the first one", async () => {
    const requestId = randomUUID();
    await members.adjust(manager, customerId, { points: 7, reason: "Mismatch check", requestId });
    await expect(members.adjust(manager, customerId, { points: 70, reason: "Mismatch check", requestId })).rejects.toMatchObject({
      response: { code: "LOYALTY_REQUEST_REUSED" },
    });
    await expect(members.adjust(manager, customerId, { points: 7, reason: "Another reason", requestId })).rejects.toMatchObject({
      response: { code: "LOYALTY_REQUEST_REUSED" },
    });
    const undo = await members.adjust(manager, customerId, { points: -7, reason: "Undo mismatch check", requestId: randomUUID() });
    expect(undo.member.pointsBalance).toBe(300);
  });

  it("can't take more than the balance", async () => {
    await expect(members.adjust(manager, customerId, { points: -301, reason: "Too many", requestId: randomUUID() })).rejects.toMatchObject({
      response: { code: "LOYALTY_ADJUST_BELOW_ZERO", available: 300 },
    });
    const taken = await members.adjust(manager, customerId, { points: -100, reason: "Entered twice", requestId: randomUUID() });
    expect(taken.member.pointsBalance).toBe(200);
  });

  it("lists the ledger newest first, with who did it", async () => {
    const page = await members.ledger(fx.tenantId, customerId, { page: 1, pageSize: 1 });
    expect(page.total).toBe(6);
    expect(page.items[0]).toMatchObject({ kind: "adjust", points: -100, reason: "Entered twice" });
    expect(page.items[0]!.actor?.id).toBe(fx.managerId);
  });

  it("lets only the owner set a tier by hand, until a date", async () => {
    const gold = (await members.getSettings(fx.tenantId)).tiers.find((t) => t.name === "Gold")!;
    const until = daysFromToday(60).toISOString();
    await expect(
      members.setOverride(manager, customerId, { tierId: gold.id, reason: "Hospital staff", until }),
    ).rejects.toMatchObject({ response: { code: "LOYALTY_OWNER_ONLY" } });
    await expect(
      members.setOverride(owner, customerId, { tierId: gold.id, reason: "Hospital staff", until: daysFromToday(-1).toISOString() }),
    ).rejects.toMatchObject({ response: { code: "LOYALTY_OVERRIDE_UNTIL" } });

    const set = await members.setOverride(owner, customerId, { tierId: gold.id, reason: "Hospital staff", until });
    expect(set.tier?.name).toBe("Gold");
    expect(set.reachedTier?.name).toBe("Member");
    expect(set.override).toMatchObject({ reason: "Hospital staff" });
    expect(set.perks?.priority).toBe(true);

    const badges = await members.badges(fx.tenantId, [customerId, randomUUID()]);
    expect(badges.programEnabled).toBe((await members.getSettings(fx.tenantId)).enabled);
    expect(badges.items).toEqual([
      expect.objectContaining({ customerId, tier: expect.objectContaining({ name: "Gold" }), priority: true }),
    ]);

    const goldCount = async (at?: Date) =>
      (await members.memberCounts(fx.tenantId, at)).byTier.find((t) => t.tierId === gold.id)?.members ?? 0;
    expect(await goldCount()).toBe((await goldCount(daysFromToday(61))) + 1);

    // The directory's tier chip follows the hand-set tier while it lasts.
    const directory = new CustomersService(prisma as never);
    const inGold = await directory.list(fx.tenantId, { loyalty: gold.id, pageSize: 100 });
    expect(inGold.items.map((c) => c.id)).toContain(customerId);
    const memberTier = (await members.getSettings(fx.tenantId)).tiers.find((t) => t.name === "Member")!;
    const inMember = await directory.list(fx.tenantId, { loyalty: memberTier.id, pageSize: 100 });
    expect(inMember.items.map((c) => c.id)).not.toContain(customerId);
    const afterEnd = await directory.list(fx.tenantId, { loyalty: gold.id, pageSize: 100 }, daysFromToday(61));
    expect(afterEnd.items.map((c) => c.id)).not.toContain(customerId);

    const cleared = await members.clearOverride(owner, customerId);
    expect(cleared.tier?.name).toBe("Member");
    expect(cleared.override).toBeNull();
    expect((await directory.list(fx.tenantId, { loyalty: memberTier.id, pageSize: 100 })).items.map((c) => c.id)).toContain(
      customerId,
    );

    const history = await members.tierHistory(fx.tenantId, customerId);
    expect(history.items.map((h) => h.reason)).toEqual(["override_ended", "override", "enrolled"]);
    expect(history.items[1]).toMatchObject({ to: { name: "Gold" }, from: { name: "Member" }, actor: { id: fx.ownerId } });
  });

  it("keeps the consent record: the wording, who took it and where", async () => {
    const { member, creditEarnsWhenPaid } = await members.forCustomer(fx.tenantId, customerId);
    expect(member?.consent).toMatchObject({ text: LOYALTY_CONSENT_TEXT, takenBy: { id: fx.managerId } });
    // The customer page's Account tab says how credit sales earn from this.
    expect(typeof creditEarnsWhenPaid).toBe("boolean");
  });

  it("ends points and tier on leaving, and lets them join again from zero", async () => {
    const left = await members.leave(manager, customerId, {});
    expect(left).toMatchObject({ status: "left", pointsBalance: 0, tier: null, perks: null });
    const reasons = await prisma.customerTierChange.findMany({ where: { memberId }, select: { reason: true } });
    expect(reasons.map((r) => r.reason)).toContain(LoyaltyTierChangeReason.left);
    await expect(members.adjust(manager, customerId, { points: 10, reason: "After leaving", requestId: randomUUID() })).rejects.toMatchObject({
      response: { code: "LOYALTY_NOT_MEMBER" },
    });

    const back = await members.enrol(manager, customerId, { consentText: LOYALTY_CONSENT_TEXT });
    expect(back).toMatchObject({ status: "active", pointsBalance: 0, memberId });
    expect(back.tier?.name).toBe("Member");

    const directory = new CustomersService(prisma as never);
    const stranger = await customer("not a member");
    const enrolled = await directory.list(fx.tenantId, { loyalty: "members", pageSize: 100 });
    expect(enrolled.items.map((c) => c.id)).toContain(customerId);
    expect(enrolled.items.map((c) => c.id)).not.toContain(stranger.id);
  });
});

describe("report", () => {
  it("counts members, points and member sales for the period", async () => {
    const report = await members.report(fx.tenantId, {});
    expect(report.members.active).toBeGreaterThanOrEqual(3);
    expect(report.members.joined).toBe(report.members.active);
    expect(report.points.earned).toBe(125);
    expect(report.points.adjusted).toBe(300 - 100 - 200);
    expect(report.outstanding.points).toBe(125);
    expect(report.outstanding.value).toBe("125.00");
    expect(report.memberSales.count).toBe(1);
    expect(report.memberSales.eligibleSpend).toBe("10000.00");
    expect(report.byTier.find((row) => row.tier.name === "Silver")?.members).toBe(1);
  });

  it("refuses a period over a year", async () => {
    await expect(
      members.report(fx.tenantId, { from: "2025-01-01T00:00:00Z", to: "2026-06-01T00:00:00Z" }),
    ).rejects.toMatchObject({ response: { code: "LOYALTY_REPORT_RANGE" } });
  });
});

// After the report, which counts every member and point in this tenant.
describe("directory follow-up lists", () => {
  const directory = () => new CustomersService(prisma as never);
  const ids = async (loyaltyChip: string) =>
    (await directory().list(fx.tenantId, { loyalty: loyaltyChip, pageSize: 100 })).items.map((c) => c.id);

  async function memberWith(label: string, data: Record<string, unknown> = {}) {
    const c = await customer(label);
    const { memberId } = await members.enrol(manager, c.id, { consentText: LOYALTY_CONSENT_TEXT });
    if (Object.keys(data).length > 0) await prisma.customerLoyalty.update({ where: { id: memberId }, data });
    return { customerId: c.id, memberId };
  }

  it("finds members within reach of the tier above theirs, by spend and visits", async () => {
    const [first, second, third] = await prisma.loyaltyTier.findMany({ where: { tenantId: fx.tenantId }, orderBy: { rank: "asc" } });
    expect(third).toBeDefined();
    const floor = (tier: { qualifyingSpend: unknown }) => Math.ceil(Number(tier.qualifyingSpend) * LOYALTY_CLOSE_SHARE);
    const visitsFor = (tier: { minVisits: number }) => Math.max(0, tier.minVisits - LOYALTY_CLOSE_VISITS);

    const nearSecond = await memberWith("near second", { tierId: first!.id, qualifyingSpend: floor(second!), qualifyingVisits: visitsFor(second!) });
    const farFromSecond = await memberWith("far from second", { tierId: first!.id, qualifyingSpend: Math.max(0, floor(second!) - 1000), qualifyingVisits: 0 });
    const nearThird = await memberWith("near third", { tierId: second!.id, qualifyingSpend: floor(third!), qualifyingVisits: visitsFor(third!) });
    const shortOfVisits = await memberWith("short of visits", {
      tierId: second!.id,
      qualifyingSpend: floor(third!),
      qualifyingVisits: Math.max(0, visitsFor(third!) - 1),
    });

    const close = await ids(LOYALTY_DIRECTORY_CLOSE);
    expect(close).toEqual(expect.arrayContaining([nearSecond.customerId, nearThird.customerId]));
    expect(close).not.toContain(farFromSecond.customerId);
    if (third!.minVisits > LOYALTY_CLOSE_VISITS) expect(close).not.toContain(shortOfVisits.customerId);
  });

  it("finds members with no sale since they joined more than the lapsing days ago", async () => {
    const longAgo = daysFromToday(-(LOYALTY_LAPSING_DAYS + 10));
    const lapsed = await memberWith("lapsed", { enrolledAt: longAgo });
    const recentBuyer = await memberWith("recent buyer", { enrolledAt: longAgo });
    await sell(recentBuyer.customerId, 1);
    const justJoined = await memberWith("just joined");

    const lapsing = await ids(LOYALTY_DIRECTORY_LAPSING);
    expect(lapsing).toContain(lapsed.customerId);
    expect(lapsing).not.toContain(recentBuyer.customerId);
    expect(lapsing).not.toContain(justJoined.customerId);
  });

  it("finds members whose points expire within 30 days", async () => {
    const soon = await memberWith("expiring soon");
    await members.adjust(manager, soon.customerId, { points: 50, reason: "Expiry list test", requestId: randomUUID() });
    await prisma.loyaltyLedgerEntry.updateMany({ where: { memberId: soon.memberId }, data: { expiresAt: daysFromToday(10) } });
    const later = await memberWith("expiring later");
    await members.adjust(manager, later.customerId, { points: 50, reason: "Expiry list test", requestId: randomUUID() });

    const expiring = await ids(LOYALTY_DIRECTORY_EXPIRING);
    expect(expiring).toContain(soon.customerId);
    expect(expiring).not.toContain(later.customerId);
  });

  it("shows 12-month spend on the directory badges", async () => {
    const spender = await memberWith("spender", { qualifyingSpend: "12345.60" });
    const { items } = await members.badges(fx.tenantId, [spender.customerId]);
    expect(items[0]).toMatchObject({ customerId: spender.customerId, qualifyingSpend: "12345.60" });
  });
});

describe("opening points from an import (OB1 C3)", () => {
  it("wait until the customer joins, then post once", async () => {
    const c = await customer("opening points");
    await prisma.customerOpeningBalance.create({
      data: { tenantId: fx.tenantId, customerId: c.id, amount: "0", points: 140, owedSince: new Date(), createdBy: fx.ownerId },
    });
    const joined = await members.enrol(manager, c.id, { consentText: LOYALTY_CONSENT_TEXT });
    expect(joined.pointsBalance).toBe(140);
    const opening = await prisma.customerOpeningBalance.findFirstOrThrow({ where: { tenantId: fx.tenantId, customerId: c.id } });
    expect(opening.pointsPostedAt).not.toBeNull();
    // A second call finds nothing left to post.
    expect(
      await prisma.$transaction((tx) =>
        loyalty.postOpeningPoints(tx, { tenantId: fx.tenantId, customerId: c.id, actorUserId: fx.managerId, now: new Date() }),
      ),
    ).toBe(0);
    expect(
      await prisma.auditEvent.count({ where: { tenantId: fx.tenantId, eventName: "loyalty.opening_points_posted", payload: { path: ["customerId"], equals: c.id } } }),
    ).toBe(1);
  });
});
