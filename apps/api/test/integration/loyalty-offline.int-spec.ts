import { randomUUID } from "node:crypto";
import { LoyaltyMemberStatus } from "@prisma/client";
import { LoyaltyEarningService } from "../../src/loyalty/loyalty-earning.service";
import { LoyaltyService } from "../../src/loyalty/loyalty.service";
import { BusinessHoursAcknowledgements } from "../../src/terminals/business-hours-acknowledgements.service";
import { OfflineJournalService } from "../../src/terminals/journal/offline-journal.service";
import { OfflineSupportRecords } from "../../src/terminals/offline-support-records.service";
import {
  access,
  audit,
  config,
  counter,
  offlineJournal,
  prisma,
  request,
  shifts,
  stock,
  supportEvidence,
  type Counter,
} from "./offline-counter.kit";

/**
 * C1 #397 phase 5b: an offline sale that carries the member's mobile number earns their points
 * when the counter syncs, exactly as the same sale would have online.
 */

const loyalty = new LoyaltyService(prisma as never);
const earning = new LoyaltyEarningService(loyalty);
const journal = new OfflineJournalService(
  prisma as never, access, audit, stock,
  new OfflineSupportRecords(access, audit, new BusinessHoursAcknowledgements(access, audit)),
  shifts, config as never, supportEvidence, earning,
);
const sync = (c: Counter, parts: Parameters<typeof request>[1]) =>
  journal.sync(c.cashier, c.fx.mainBranchId, request(c, parts));

afterAll(async () => prisma.$disconnect());

async function member(c: Counter, phone: string, status: LoyaltyMemberStatus = LoyaltyMemberStatus.active) {
  const customer = await prisma.customer.create({ data: { tenantId: c.fx.tenantId, fullName: `Member ${phone}`, phone } });
  const tier = await prisma.loyaltyTier.findFirstOrThrow({ where: { tenantId: c.fx.tenantId }, orderBy: { rank: "asc" } });
  const row = await prisma.customerLoyalty.create({
    data: {
      tenantId: c.fx.tenantId, customerId: customer.id, status, enrolledBy: c.fx.ownerId,
      enrolledBranchId: c.fx.mainBranchId, consentText: "test consent", consentAt: new Date(),
      tierId: tier.id, tierSince: new Date(), tierHeldUntil: new Date(Date.now() + 365 * 86_400_000),
      ...(status === LoyaltyMemberStatus.left ? { leftAt: new Date(), leftBy: c.fx.ownerId } : {}),
    },
  });
  return { customerId: customer.id, memberId: row.id };
}

async function programme(c: Counter, enabled: boolean) {
  await prisma.$transaction((tx) => loyalty.ensureProgram(tx, c.fx.tenantId, c.fx.ownerId));
  await prisma.loyaltyProgram.update({ where: { tenantId: c.fx.tenantId }, data: { enabled } });
}

const randomMobile = () => `7${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

describe("offline sales and loyalty (C1 #397 phase 5b)", () => {
  it("earns for the one active member whose mobile was typed, however either number is written", async () => {
    const c = await counter({ main: 40 });
    await programme(c, true);
    const digits = randomMobile();
    const { customerId, memberId } = await member(c, `0${digits.slice(0, 2)} ${digits.slice(2, 5)} ${digits.slice(5)}`);

    const j = offlineJournal(c);
    const workSessionId = randomUUID();
    const cashierIn = j.signIn(c.cashier.userId, workSessionId);
    const open = j.open(cashierIn, 0);
    const memberSale = j.sale(cashierIn, [[c.batches.main, 10]], { loyaltyMobile: `+94${digits}` });
    const unknownSale = j.sale(cashierIn, [[c.batches.main, 1]], { loyaltyMobile: `0${randomMobile()}` });
    const walkIn = j.sale(cashierIn, [[c.batches.main, 1]]);

    const response = await sync(c, { staffSignIns: [cashierIn], commands: [open, memberSale, unknownSale, walkIn] });
    expect(response.payload.acknowledgements.map((a) => a.status)).toEqual(["committed", "committed", "committed", "committed"]);

    const rows = await prisma.sale.findMany({
      where: { tenantId: c.fx.tenantId, offlineCommandId: { not: null } },
      orderBy: { soldAt: "asc" },
      select: { id: true, customerId: true, offlineCommandId: true },
    });
    expect(rows.map((r) => r.offlineCommandId)).toEqual(
      [memberSale, unknownSale, walkIn].map((s) => s.payload.commandId),
    );
    // Only the matched sale is the member's; the others stay walk-in sales.
    expect(rows.map((r) => r.customerId)).toEqual([customerId, null, null]);

    const earned = await prisma.loyaltySale.findUniqueOrThrow({ where: { saleId: rows[0]!.id } });
    expect(earned.earnedPoints).toBeGreaterThan(0);
    const lot = await prisma.loyaltyLedgerEntry.findFirstOrThrow({ where: { memberId, saleId: rows[0]!.id } });
    expect(lot.dedupeKey).toBe(`earn:sale:${rows[0]!.id}`);
    expect(lot.points).toBe(earned.earnedPoints);
    const balance = await prisma.customerLoyalty.findUniqueOrThrow({ where: { id: memberId } });
    expect(balance.pointsBalance).toBe(earned.earnedPoints);
    expect(await prisma.loyaltySale.count({ where: { saleId: { in: [rows[1]!.id, rows[2]!.id] } } })).toBe(0);

    // The audit says a number was typed and whom it matched, never the number itself.
    const committed = await prisma.auditEvent.findMany({
      where: { tenantId: c.fx.tenantId, eventName: "sale.offline_committed" },
    });
    const payloadOf = (saleId: string) =>
      committed.find((e) => e.entityId === saleId)!.payload as Record<string, unknown>;
    expect(rows.map((r) => ("loyaltyCustomerId" in payloadOf(r.id) ? payloadOf(r.id).loyaltyCustomerId : "none"))).toEqual([customerId, null, "none"]);
    expect(JSON.stringify(committed.map((e) => e.payload))).not.toContain(digits);

    // A retried upload replays the receipts and earns nothing twice.
    await sync(c, { staffSignIns: [cashierIn], commands: [open, memberSale, unknownSale, walkIn] });
    expect(await prisma.loyaltyLedgerEntry.count({ where: { memberId } })).toBe(1);
  });

  it("earns nothing for a member who left, or while the programme is off", async () => {
    const c = await counter({ main: 40 });
    await programme(c, true);
    const leftDigits = randomMobile();
    await member(c, `0${leftDigits}`, LoyaltyMemberStatus.left);
    const offDigits = randomMobile();
    await member(c, `0${offDigits}`);

    const j = offlineJournal(c);
    const cashierIn = j.signIn(c.cashier.userId, randomUUID());
    const open = j.open(cashierIn, 0);
    const leftSale = j.sale(cashierIn, [[c.batches.main, 2]], { loyaltyMobile: `0${leftDigits}` });
    await sync(c, { staffSignIns: [cashierIn], commands: [open, leftSale] });

    await prisma.loyaltyProgram.update({ where: { tenantId: c.fx.tenantId }, data: { enabled: false } });
    const offSale = j.sale(cashierIn, [[c.batches.main, 2]], { loyaltyMobile: `0${offDigits}` });
    const response = await sync(c, { staffSignIns: [cashierIn], commands: [offSale] });
    expect(response.payload.acknowledgements.map((a) => a.status)).toEqual(["committed"]);

    const rows = await prisma.sale.findMany({
      where: { tenantId: c.fx.tenantId, offlineCommandId: { not: null } },
      select: { customerId: true },
    });
    expect(rows.map((r) => r.customerId)).toEqual([null, null]);
    expect(await prisma.loyaltyLedgerEntry.count({ where: { tenantId: c.fx.tenantId } })).toBe(0);
  });
});
