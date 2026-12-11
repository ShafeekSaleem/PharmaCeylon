import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { LoyaltyLedgerKind } from "@prisma/client";
import { LoyaltyService } from "../../src/loyalty/loyalty.service";
import { createPrisma, createTenant, type TenantFixture } from "./fixtures";

/**
 * C1 #397 phase 1: the points ledger. A balance always equals its ledger, spending is safe when
 * two counters try at once, retries post once, spends and expiry take the oldest points first,
 * and a take-back that finds the points already spent leaves a debt the next earn pays off.
 */
const prisma = createPrisma();
const loyalty = new LoyaltyService(prisma as never);
let fx: TenantFixture;

const DAY = 86_400_000;
const at = (days: number) => new Date(Date.UTC(2026, 0, 1) + days * DAY);

async function newMember(label: string) {
  const customer = await prisma.customer.create({
    data: { tenantId: fx.tenantId, fullName: `Member ${label}`, phone: `077${Math.floor(Math.random() * 1e7)}` },
  });
  return prisma.customerLoyalty.create({
    data: {
      tenantId: fx.tenantId,
      customerId: customer.id,
      enrolledBy: fx.ownerId,
      enrolledBranchId: fx.mainBranchId,
      consentText: "test consent",
      consentAt: new Date(),
    },
  });
}

function earn(memberId: string, points: number, key: string, occurredDay = 0, expiryDay = 365) {
  return prisma.$transaction((tx) =>
    loyalty.post(tx, {
      tenantId: fx.tenantId,
      memberId,
      kind: LoyaltyLedgerKind.earn,
      points,
      dedupeKey: key,
      occurredAt: at(occurredDay),
      expiresAt: at(expiryDay),
      branchId: fx.mainBranchId,
    }),
  );
}

function take(memberId: string, kind: LoyaltyLedgerKind, points: number, key: string) {
  return prisma.$transaction((tx) =>
    loyalty.post(tx, {
      tenantId: fx.tenantId,
      memberId,
      kind,
      points: -points,
      dedupeKey: key,
      occurredAt: at(10),
      branchId: fx.mainBranchId,
      actorUserId: fx.clerkId,
    }),
  );
}

async function balance(memberId: string) {
  const member = await prisma.customerLoyalty.findUniqueOrThrow({ where: { id: memberId } });
  const ledger = await prisma.loyaltyLedgerEntry.aggregate({ where: { memberId }, _sum: { points: true } });
  return { cached: member.pointsBalance, ledger: ledger._sum.points ?? 0 };
}

function reconcile() {
  return execFileSync(process.execPath, [join(__dirname, "../../scripts/reconcile-loyalty.mjs"), fx.tenantId], {
    env: process.env,
    encoding: "utf8",
  });
}

beforeAll(async () => {
  fx = await createTenant(prisma, "loyalty-ledger");
});
afterAll(async () => prisma.$disconnect());

it("posts an earn once however often it is retried", async () => {
  const member = await newMember("retry");
  const first = await earn(member.id, 120, "earn:sale:retry");
  const again = await earn(member.id, 120, "earn:sale:retry");
  expect(first.replayed).toBe(false);
  expect(again.replayed).toBe(true);
  expect(again.entry.id).toBe(first.entry.id);
  expect(await balance(member.id)).toEqual({ cached: 120, ledger: 120 });
});

it("spends the oldest points first and records which lots paid", async () => {
  const member = await newMember("fifo");
  const old = await earn(member.id, 100, "earn:fifo:old", 0, 100);
  const newer = await earn(member.id, 100, "earn:fifo:new", 5, 200);
  const spend = await take(member.id, LoyaltyLedgerKind.redeem, 150, "redeem:fifo");
  const lots = await prisma.loyaltyLedgerEntry.findMany({
    where: { id: { in: [old.entry.id, newer.entry.id] } },
    orderBy: { expiresAt: "asc" },
  });
  expect(lots.map((lot) => lot.remainingPoints)).toEqual([0, 50]);
  const allocations = await prisma.loyaltyPointAllocation.findMany({
    where: { debitEntryId: spend.entry.id },
    orderBy: { points: "desc" },
  });
  expect(allocations.map((a) => [a.lotEntryId, a.points])).toEqual([
    [old.entry.id, 100],
    [newer.entry.id, 50],
  ]);
  expect(spend.balance).toBe(50);
});

it("refuses to spend more than the balance", async () => {
  const member = await newMember("short");
  await earn(member.id, 80, "earn:short");
  await expect(take(member.id, LoyaltyLedgerKind.redeem, 100, "redeem:short")).rejects.toMatchObject({
    response: { code: "LOYALTY_INSUFFICIENT_POINTS", available: 80 },
  });
  expect(await balance(member.id)).toEqual({ cached: 80, ledger: 80 });
});

it("lets only one of two counters spend the same points at once", async () => {
  const member = await newMember("race");
  await earn(member.id, 500, "earn:race");
  const results = await Promise.allSettled([
    take(member.id, LoyaltyLedgerKind.redeem, 400, "redeem:race:a"),
    take(member.id, LoyaltyLedgerKind.redeem, 400, "redeem:race:b"),
  ]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
  expect(await balance(member.id)).toEqual({ cached: 100, ledger: 100 });
});

it("takes back points already spent as a debt the next earn pays off", async () => {
  const member = await newMember("debt");
  await earn(member.id, 200, "earn:debt:sale");
  await take(member.id, LoyaltyLedgerKind.redeem, 200, "redeem:debt");
  const takeBack = await take(member.id, LoyaltyLedgerKind.earn_reversal, 200, "earn_reversal:debt");
  expect(takeBack.balance).toBe(-200);
  await expect(take(member.id, LoyaltyLedgerKind.redeem, 100, "redeem:debt:2")).rejects.toMatchObject({
    response: { code: "LOYALTY_INSUFFICIENT_POINTS" },
  });
  const next = await earn(member.id, 250, "earn:debt:next");
  expect(next.balance).toBe(50);
  const lot = await prisma.loyaltyLedgerEntry.findUniqueOrThrow({ where: { id: next.entry.id } });
  expect(lot.remainingPoints).toBe(50);
  expect(await balance(member.id)).toEqual({ cached: 50, ledger: 50 });
});

it("expires each lot once, on its date, and only what is left of it", async () => {
  const member = await newMember("expiry");
  const due = await earn(member.id, 100, "earn:expiry:due", 0, 30);
  await earn(member.id, 100, "earn:expiry:later", 0, 400);
  await take(member.id, LoyaltyLedgerKind.redeem, 40, "redeem:expiry");

  const first = await loyalty.expireDue(fx.tenantId, at(31));
  const second = await loyalty.expireDue(fx.tenantId, at(31));
  expect(first.points).toBe(60);
  expect(second.points).toBe(0);

  const expired = await prisma.loyaltyLedgerEntry.findMany({
    where: { memberId: member.id, kind: LoyaltyLedgerKind.expire },
  });
  expect(expired.map((row) => row.points)).toEqual([-60]);
  expect(expired[0]!.dedupeKey).toBe(`expire:lot:${due.entry.id}`);
  expect(await balance(member.id)).toEqual({ cached: 100, ledger: 100 });
});

it("needs a reason for an adjustment and an expiry for points added", async () => {
  const member = await newMember("shape");
  await expect(
    prisma.$transaction((tx) =>
      loyalty.post(tx, {
        tenantId: fx.tenantId,
        memberId: member.id,
        kind: LoyaltyLedgerKind.adjust,
        points: 50,
        dedupeKey: "adjust:shape",
        occurredAt: at(0),
        expiresAt: at(365),
      }),
    ),
  ).rejects.toThrow("reason");
  await expect(
    prisma.$transaction((tx) =>
      loyalty.post(tx, {
        tenantId: fx.tenantId,
        memberId: member.id,
        kind: LoyaltyLedgerKind.earn,
        points: 50,
        dedupeKey: "earn:shape",
        occurredAt: at(0),
      }),
    ),
  ).rejects.toThrow("expiry");
});

it("does not let another pharmacy's member be posted to", async () => {
  const other = await createTenant(prisma, "loyalty-ledger-other");
  const member = await newMember("isolation");
  await expect(
    prisma.$transaction((tx) =>
      loyalty.post(tx, {
        tenantId: other.tenantId,
        memberId: member.id,
        kind: LoyaltyLedgerKind.earn,
        points: 10,
        dedupeKey: "earn:isolation",
        occurredAt: at(0),
        expiresAt: at(365),
      }),
    ),
  ).rejects.toThrow("Loyalty member not found");
});

it("stores the starting programme and tiers once, switched off", async () => {
  const first = await prisma.$transaction((tx) => loyalty.ensureProgram(tx, fx.tenantId, fx.ownerId));
  const again = await prisma.$transaction((tx) => loyalty.ensureProgram(tx, fx.tenantId, fx.ownerId));
  expect(again.id).toBe(first.id);
  expect(first.enabled).toBe(false);
  const tiers = await loyalty.listTiers(fx.tenantId);
  expect(tiers.map((t) => [t.name, Number(t.qualifyingSpend), t.minVisits, Number(t.earnMultiplier)])).toEqual([
    ["Member", 0, 0, 1],
    ["Silver", 25_000, 0, 1.25],
    ["Gold", 75_000, 4, 1.5],
    ["Platinum", 200_000, 6, 2],
  ]);
});

it("reconciles every member's balance with the ledger", () => {
  expect(reconcile()).toContain("Loyalty reconciliation passed");
});
