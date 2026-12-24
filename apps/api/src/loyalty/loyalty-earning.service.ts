import { Injectable } from "@nestjs/common";
import {
  GoodsReturnStatus,
  GoodsReturnType,
  LoyaltyLedgerKind,
  LoyaltyMemberStatus,
  LoyaltyTierChangeReason,
  PaymentMethod,
  Prisma,
  SaleStatus,
  type CustomerLoyalty,
  type LoyaltyTier,
} from "@prisma/client";
import type { LoyaltyReceipt } from "@pharmaceylon/shared";
import { businessDateKey, safeTimeZone } from "../common/business-date.util";
import {
  addMonths,
  classifyLoyaltyItem,
  expiryFor,
  mobileKey,
  paidCreditCents,
  pointsForSpend,
  pointsToTakeBack,
  qualifyingTier,
  refundedEligibleCents,
  saleEarning,
  tierBelow,
  toCents,
  type EarningBasisLine,
} from "./loyalty-math";
import { LoyaltyService } from "./loyalty.service";
import { receiptMobile } from "./sms/loyalty-sms";

type Tx = Prisma.TransactionClient;

/** A refund soon after an upgrade that takes spend back under the line undoes the upgrade. */
export const UPGRADE_UNDO_DAYS = 30;
/** Qualifying spend and visits look back this far; a tier reached is held this long. */
export const QUALIFYING_MONTHS = 12;

export type SaleEarnResult = {
  memberId: string;
  points: number;
  balance: number;
  tierId: string | null;
  replayed: boolean;
};

export type TakeBackResult = { memberId: string; points: number; balance: number } | null;

const cents = (amount: number) => new Prisma.Decimal(amount).div(100);

/** What earning reads from a sale: its lines with their product class, and how it was paid. */
const SALE_EARNING_SELECT = {
  id: true,
  branchId: true,
  customerId: true,
  soldAt: true,
  grandTotal: true,
  items: {
    select: {
      productId: true,
      batchId: true,
      qty: true,
      lineTotal: true,
      taxAmount: true,
      product: {
        select: {
          isControlled: true,
          requiresPrescription: true,
          registrationNo: true,
          nmraReferenceId: true,
          schedule: true,
        },
      },
    },
  },
  payments: { select: { method: true, amount: true } },
} satisfies Prisma.SaleSelect;

type EarningSale = Prisma.SaleGetPayload<{ select: typeof SALE_EARNING_SELECT }>;

function earningFor(
  sale: EarningSale,
  program: Parameters<typeof saleEarning>[0]["program"],
  multiplier: Prisma.Decimal,
) {
  const paidBy = (method: PaymentMethod) =>
    sale.payments
      .filter((payment) => payment.method === method)
      .reduce((sum, payment) => sum.add(payment.amount), new Prisma.Decimal(0));
  return saleEarning({
    lines: sale.items.map((item) => ({
      productId: item.productId,
      batchId: item.batchId,
      qty: item.qty,
      itemClass: classifyLoyaltyItem(item.product),
      lineTotal: item.lineTotal,
      taxAmount: item.taxAmount,
    })),
    program,
    grandTotal: sale.grandTotal,
    creditTotal: paidBy(PaymentMethod.credit),
    pointsTotal: paidBy(PaymentMethod.loyalty_points),
    multiplier,
  });
}

/**
 * C1 #397 phase 2: points for member sales, taken back on voids and refunds, and the tier rules.
 *
 * Every method runs in the caller's transaction, the one that posts, voids or refunds the sale,
 * so a sale and its points stand or fall together. Points go through `LoyaltyService.post`,
 * which locks the member row; the member is locked here first, after any stock locks the sale
 * path took, so the order is always stock then member.
 *
 * Only this file and `loyalty.service.ts` write loyalty tables (`check:loyalty-writes`).
 */
@Injectable()
export class LoyaltyEarningService {
  constructor(private readonly loyalty: LoyaltyService) {}

  /**
   * C1 #397: the member discount on retail items a customer gets today: the percent of the tier
   * in force (an owner's override first), or null for a walk-in, a customer who isn't an active
   * member, a tier at 0% or the programme off. Read only, in the checkout's transaction.
   */
  async memberDiscountFor(
    tx: Tx,
    tenantId: string,
    customerId: string,
    now = new Date(),
  ): Promise<{ percent: Prisma.Decimal; tierName: string } | null> {
    const program = await this.loyalty.getProgram(tenantId, tx);
    if (!program.enabled) return null;
    const member = await tx.customerLoyalty.findFirst({ where: { tenantId, customerId } });
    if (!member || member.status !== LoyaltyMemberStatus.active) return null;
    const tiers = await this.loyalty.listTiers(tenantId, tx);
    const tier =
      (overrideActive(member, now) ? tiers.find((t) => t.id === member.overrideTierId) : undefined) ??
      tiers.find((t) => t.id === member.tierId);
    if (!tier) return null;
    const percent = new Prisma.Decimal(tier.memberDiscountPercent);
    return percent.gt(0) ? { percent, tierName: tier.name } : null;
  }

  /**
   * C1 #397 phase 6: the rewards box for a sale's printed receipt: the member's tier, the tier
   * whose discount the sale took, points spent on and earned by this sale (less any taken back
   * since), the balance now and the masked mobile. Null unless the pharmacy
   * prints points on receipts, the programme is on and the sale's customer is a member. Read only.
   */
  async receiptFor(
    tx: Tx,
    tenantId: string,
    saleId: string,
    now = new Date(),
  ): Promise<LoyaltyReceipt | null> {
    const settings = await tx.tenantSettings.findUnique({
      where: { tenantId },
      select: { receiptShowLoyaltyPoints: true },
    });
    if (!settings?.receiptShowLoyaltyPoints) return null;
    const program = await this.loyalty.getProgram(tenantId, tx);
    if (!program.enabled) return null;
    const sale = await tx.sale.findFirst({
      where: { id: saleId, tenantId },
      select: { customer: { select: { id: true, phone: true } } },
    });
    if (!sale?.customer) return null;
    const member = await tx.customerLoyalty.findFirst({ where: { tenantId, customerId: sale.customer.id } });
    if (!member) return null;
    const rows = await tx.loyaltyLedgerEntry.groupBy({
      by: ["kind"],
      where: {
        tenantId,
        memberId: member.id,
        saleId,
        kind: { in: [LoyaltyLedgerKind.earn, LoyaltyLedgerKind.earn_reversal, LoyaltyLedgerKind.redeem] },
      },
      _sum: { points: true },
    });
    const sum = (kind: LoyaltyLedgerKind) => rows.find((r) => r.kind === kind)?._sum.points ?? 0;
    const tier = await this.effectiveTier(tx, tenantId, member, now);
    // The sale can move its member up a tier, so the discount's tier is the one checkout recorded.
    const discount = await tx.auditEvent.findFirst({
      where: { tenantId, entityName: "sale", entityId: saleId, eventName: "sale.member_discount" },
      select: { payload: true },
    });
    const discountTier = (discount?.payload as { tierName?: unknown } | undefined)?.tierName;
    return {
      tierName: tier?.name ?? null,
      discountTierName: typeof discountTier === "string" ? discountTier : null,
      pointsUsed: Math.abs(sum(LoyaltyLedgerKind.redeem)),
      pointsEarned: Math.max(0, sum(LoyaltyLedgerKind.earn) + sum(LoyaltyLedgerKind.earn_reversal)),
      balance: member.pointsBalance,
      mobile: receiptMobile(sale.customer.phone),
    };
  }

  /**
   * C1 #397: the customer behind an offline sale's member mobile number (`loyaltyMobile`), or
   * null. Only when the programme is on and exactly one active member's mobile matches, however
   * either number was typed; never creates a customer or a member. Read only: the caller puts the
   * customer on the sale and then calls `earnForSale`.
   */
  async memberCustomerByMobile(tx: Tx, tenantId: string, mobile: string): Promise<string | null> {
    const key = mobileKey(mobile);
    if (key.length < 9) return null;
    const program = await this.loyalty.getProgram(tenantId, tx);
    if (!program.enabled) return null;
    const rows = await tx.$queryRaw<{ customer_id: string; phone: string }[]>`
      SELECT c.id AS customer_id, c.phone
      FROM customer c
      JOIN customer_loyalty m ON m.customer_id = c.id AND m.tenant_id = c.tenant_id
      WHERE c.tenant_id = ${tenantId}::uuid
        AND c.phone IS NOT NULL
        AND m.status = 'active'
        AND regexp_replace(c.phone, '[^0-9]', '', 'g') LIKE ${`%${key}`}
      LIMIT 5`;
    const matches = rows.filter((row) => mobileKey(row.phone) === key);
    return matches.length === 1 ? matches[0].customer_id : null;
  }

  /**
   * Points for a sale that just posted, when the programme is on and the customer is an active
   * member. Records what the sale counted for, earns at the tier held at the sale, and moves the
   * member up a tier when this sale takes them over the next line. Safe to call twice.
   */
  async earnForSale(
    tx: Tx,
    input: { tenantId: string; saleId: string; actorUserId: string | null; now?: Date },
  ): Promise<SaleEarnResult | null> {
    const { tenantId, saleId } = input;
    const program = await this.loyalty.getProgram(tenantId, tx);
    if (!program.enabled) return null;

    const sale = await tx.sale.findFirst({
      where: { id: saleId, tenantId },
      select: SALE_EARNING_SELECT,
    });
    if (!sale?.customerId) return null;
    const found = await tx.customerLoyalty.findFirst({
      where: { tenantId, customerId: sale.customerId },
      select: { id: true },
    });
    if (!found) return null;

    await this.loyalty.lockMember(tx, tenantId, found.id);
    const member = await this.member(tx, tenantId, found.id);
    if (member.status !== LoyaltyMemberStatus.active) return null;

    const existing = await tx.loyaltySale.findUnique({ where: { saleId } });
    if (existing) {
      return {
        memberId: member.id,
        points: existing.earnedPoints,
        balance: member.pointsBalance,
        tierId: member.tierId,
        replayed: true,
      };
    }

    const now = input.now ?? new Date();
    const tier = await this.effectiveTier(tx, tenantId, member, now);
    const multiplier = tier?.earnMultiplier ?? new Prisma.Decimal(1);
    const earning = earningFor(sale, program, multiplier);

    await tx.loyaltySale.create({
      data: {
        tenantId,
        saleId,
        memberId: member.id,
        branchId: sale.branchId,
        soldAt: sale.soldAt,
        eligibleAmount: cents(earning.eligibleCents),
        earningAmount: cents(earning.earningCents),
        earnMultiplier: multiplier,
        earnedPoints: earning.points,
        lines: earning.lines as unknown as Prisma.InputJsonValue,
      },
    });

    let balance = member.pointsBalance;
    if (earning.points > 0) {
      const posted = await this.loyalty.post(tx, {
        tenantId,
        memberId: member.id,
        kind: LoyaltyLedgerKind.earn,
        points: earning.points,
        dedupeKey: `earn:sale:${saleId}`,
        occurredAt: sale.soldAt,
        expiresAt: expiryFor(sale.soldAt, program.expiryMonths),
        saleId,
        branchId: sale.branchId,
        actorUserId: input.actorUserId,
      });
      balance = posted.balance;
    }

    const standing = await this.refreshStanding(tx, tenantId, member.id, {
      now,
      saleId,
      actorUserId: input.actorUserId,
    });
    return { memberId: member.id, points: earning.points, balance, tierId: standing.tierId, replayed: false };
  }

  /**
   * The value of a sale's lines that earn points, net of tax: the most of the bill points may pay
   * for, since points spent on medicines that never earn would be an inducement to buy them.
   */
  async eligibleCentsForSale(tx: Tx, tenantId: string, saleId: string): Promise<number> {
    const program = await this.loyalty.getProgram(tenantId, tx);
    const sale = await tx.sale.findFirst({ where: { id: saleId, tenantId }, select: SALE_EARNING_SELECT });
    if (!sale) return 0;
    return earningFor(sale, program, new Prisma.Decimal(1)).eligibleCents;
  }

  /**
   * At enrolment: the customer's sales from the last 12 months count toward their starting tier
   * and their visits, but earn nothing (no back-dated points). Each gets a loyalty_sale row with
   * no points, less what was already refunded, so later refunds and the monthly review see the
   * same spend. Then the member is placed in the tier that spend reaches. Call with the member
   * locked, before any sale has been counted for them.
   */
  async countPastSales(
    tx: Tx,
    input: { tenantId: string; memberId: string; customerId: string; actorUserId: string | null; now: Date },
  ): Promise<{ sales: number; tierId: string | null }> {
    const { tenantId, memberId, now } = input;
    const program = await this.loyalty.getProgram(tenantId, tx);
    const sales = await tx.sale.findMany({
      where: {
        tenantId,
        customerId: input.customerId,
        status: { in: [SaleStatus.posted, SaleStatus.partially_refunded] },
        soldAt: { gt: addMonths(now, -QUALIFYING_MONTHS), lte: now },
        loyaltySale: { is: null },
      },
      select: SALE_EARNING_SELECT,
      orderBy: { soldAt: "asc" },
    });
    const returns = await tx.goodsReturn.findMany({
      where: {
        tenantId,
        type: GoodsReturnType.customer,
        status: GoodsReturnStatus.completed,
        saleId: { in: sales.map((sale) => sale.id) },
      },
      select: { saleId: true, items: { select: { productId: true, batchId: true, qty: true } } },
    });
    for (const sale of sales) {
      const earning = earningFor(sale, program, new Prisma.Decimal(1));
      // Several returns of the same line add up before they are capped at what was sold.
      const returnedByLine = new Map<string, { productId: string; batchId: string; qty: number }>();
      for (const item of returns.filter((row) => row.saleId === sale.id).flatMap((row) => row.items)) {
        if (!item.batchId) continue;
        const key = `${item.productId}:${item.batchId}`;
        const line = returnedByLine.get(key) ?? { productId: item.productId, batchId: item.batchId, qty: 0 };
        line.qty += item.qty;
        returnedByLine.set(key, line);
      }
      const returned = [...returnedByLine.values()];
      const refunded = Math.min(earning.eligibleCents, refundedEligibleCents(earning.lines, returned));
      await tx.loyaltySale.create({
        data: {
          tenantId,
          saleId: sale.id,
          memberId,
          branchId: sale.branchId,
          soldAt: sale.soldAt,
          eligibleAmount: cents(earning.eligibleCents),
          earningAmount: cents(0),
          earnMultiplier: new Prisma.Decimal(1),
          earnedPoints: 0,
          refundedEligibleAmount: cents(refunded),
          lines: earning.lines as unknown as Prisma.InputJsonValue,
        },
      });
    }
    const standing = await this.refreshStanding(tx, tenantId, memberId, {
      now,
      actorUserId: input.actorUserId,
    });
    return { sales: sales.length, tierId: standing.tierId };
  }

  /** A void takes back every point the sale still holds and stops it counting toward tiers. */
  async takeBackForVoid(
    tx: Tx,
    input: { tenantId: string; saleId: string; actorUserId: string | null; now?: Date },
  ): Promise<TakeBackResult> {
    const row = await tx.loyaltySale.findUnique({ where: { saleId: input.saleId } });
    if (!row || row.tenantId !== input.tenantId) return null;
    await this.loyalty.lockMember(tx, input.tenantId, row.memberId);
    const fresh = await tx.loyaltySale.findUniqueOrThrow({ where: { saleId: input.saleId } });
    const points = fresh.earnedPoints - fresh.reversedPoints;
    const now = input.now ?? new Date();
    let balance = (await this.member(tx, input.tenantId, row.memberId)).pointsBalance;
    if (points > 0) {
      const posted = await this.loyalty.post(tx, {
        tenantId: input.tenantId,
        memberId: row.memberId,
        kind: LoyaltyLedgerKind.earn_reversal,
        points: -points,
        dedupeKey: `earn_reversal:void:${input.saleId}`,
        occurredAt: now,
        saleId: input.saleId,
        branchId: row.branchId,
        actorUserId: input.actorUserId,
        reason: "Sale voided",
      });
      balance = posted.balance;
    }
    await tx.loyaltySale.update({
      where: { tenantId_id: { tenantId: input.tenantId, id: row.id } },
      data: { reversedPoints: fresh.earnedPoints, counted: false, voidedAt: now },
    });
    await this.refreshStanding(tx, input.tenantId, row.memberId, {
      now,
      saleId: input.saleId,
      actorUserId: input.actorUserId,
      afterTakeBack: true,
    });
    return { memberId: row.memberId, points: -points, balance };
  }

  /**
   * A refund takes back points in proportion to the eligible value it returns, worked on the
   * running total so part refunds add up to a full one. Lines that never earned take nothing.
   */
  async takeBackForRefund(
    tx: Tx,
    input: {
      tenantId: string;
      saleId: string;
      goodsReturnId: string;
      lines: ReadonlyArray<{ productId: string; batchId: string; qty: number }>;
      wholeSaleReturned: boolean;
      actorUserId: string | null;
      now?: Date;
    },
  ): Promise<TakeBackResult> {
    const row = await tx.loyaltySale.findUnique({ where: { saleId: input.saleId } });
    if (!row || row.tenantId !== input.tenantId) return null;
    await this.loyalty.lockMember(tx, input.tenantId, row.memberId);
    const fresh = await tx.loyaltySale.findUniqueOrThrow({ where: { saleId: input.saleId } });
    const now = input.now ?? new Date();
    const basis = fresh.lines as unknown as EarningBasisLine[];
    const eligibleCents = toCents(fresh.eligibleAmount);
    const refundedAfter = Math.min(
      eligibleCents,
      toCents(fresh.refundedEligibleAmount) + refundedEligibleCents(basis, input.lines),
    );
    const points = pointsToTakeBack({
      earnedPoints: fresh.earnedPoints,
      reversedPoints: fresh.reversedPoints,
      eligibleCents,
      refundedCentsAfter: refundedAfter,
      wholeSaleReturned: input.wholeSaleReturned,
    });
    let balance = (await this.member(tx, input.tenantId, row.memberId)).pointsBalance;
    if (points > 0) {
      const posted = await this.loyalty.post(tx, {
        tenantId: input.tenantId,
        memberId: row.memberId,
        kind: LoyaltyLedgerKind.earn_reversal,
        points: -points,
        dedupeKey: `earn_reversal:return:${input.goodsReturnId}`,
        occurredAt: now,
        saleId: input.saleId,
        sourceId: input.goodsReturnId,
        branchId: row.branchId,
        actorUserId: input.actorUserId,
        reason: "Items refunded",
      });
      balance = posted.balance;
    }
    await tx.loyaltySale.update({
      where: { tenantId_id: { tenantId: input.tenantId, id: row.id } },
      data: {
        refundedEligibleAmount: cents(input.wholeSaleReturned ? eligibleCents : refundedAfter),
        reversedPoints: fresh.reversedPoints + points,
        counted: !input.wholeSaleReturned,
      },
    });
    await this.refreshStanding(tx, input.tenantId, row.memberId, {
      now,
      saleId: input.saleId,
      actorUserId: input.actorUserId,
      afterTakeBack: true,
    });
    return { memberId: row.memberId, points: -points, balance };
  }

  /**
   * C1 #397: a customer payment just finished paying a credit sale, so its credit share earns now,
   * in the payment's transaction. Points come at the multiplier stored with the sale (the tier held
   * when it was sold) and are dated, and expire, from the payment day. When the sale was partly
   * refunded before it was paid, the refunded share is taken back at once, in the same way a later
   * refund would. Does nothing for a sale that earned in full at the till (credit didn't wait), one
   * no longer counted, a member who isn't active or the programme off. Safe to call twice.
   */
  async earnForPaidCredit(
    tx: Tx,
    input: { tenantId: string; saleId: string; customerPaymentId: string; paidAt: Date; actorUserId: string | null },
  ): Promise<TakeBackResult> {
    const { tenantId, saleId, customerPaymentId } = input;
    const program = await this.loyalty.getProgram(tenantId, tx);
    if (!program.enabled) return null;
    const found = await tx.loyaltySale.findUnique({ where: { saleId } });
    if (!found || found.tenantId !== tenantId) return null;
    await this.loyalty.lockMember(tx, tenantId, found.memberId);
    const member = await this.member(tx, tenantId, found.memberId);
    if (member.status !== LoyaltyMemberStatus.active) return null;
    const row = await tx.loyaltySale.findUniqueOrThrow({ where: { saleId } });
    if (!row.counted || row.voidedAt) return null;

    const { fullCents, baseCents } = await this.creditShare(tx, tenantId, saleId, row.eligibleAmount);
    const earningCents = toCents(row.earningAmount);
    if (earningCents >= fullCents) return null;

    const points = Math.max(
      0,
      pointsForSpend(fullCents / 100, program, row.earnMultiplier) -
        pointsForSpend(Math.min(earningCents, baseCents) / 100, program, row.earnMultiplier),
    );
    const takeBack = pointsToTakeBack({
      earnedPoints: row.earnedPoints + points,
      reversedPoints: row.reversedPoints,
      eligibleCents: toCents(row.eligibleAmount),
      refundedCentsAfter: toCents(row.refundedEligibleAmount),
      wholeSaleReturned: false,
    });
    let balance = member.pointsBalance;
    if (points > 0) {
      balance = (
        await this.loyalty.post(tx, {
          tenantId,
          memberId: row.memberId,
          kind: LoyaltyLedgerKind.earn,
          points,
          dedupeKey: `earn:credit:${saleId}:${customerPaymentId}`,
          occurredAt: input.paidAt,
          expiresAt: expiryFor(input.paidAt, program.expiryMonths),
          saleId,
          sourceId: customerPaymentId,
          branchId: row.branchId,
          actorUserId: input.actorUserId,
          reason: "Credit sale paid",
        })
      ).balance;
    }
    if (takeBack > 0) {
      balance = (
        await this.loyalty.post(tx, {
          tenantId,
          memberId: row.memberId,
          kind: LoyaltyLedgerKind.earn_reversal,
          points: -takeBack,
          dedupeKey: `earn_reversal:credit_refunded:${saleId}:${customerPaymentId}`,
          occurredAt: input.paidAt,
          saleId,
          sourceId: customerPaymentId,
          branchId: row.branchId,
          actorUserId: input.actorUserId,
          reason: "Items refunded before the sale was paid",
        })
      ).balance;
    }
    await tx.loyaltySale.update({
      where: { tenantId_id: { tenantId, id: row.id } },
      data: {
        earningAmount: cents(fullCents),
        earnedPoints: row.earnedPoints + points,
        reversedPoints: row.reversedPoints + takeBack,
      },
    });
    return { memberId: row.memberId, points: points - takeBack, balance };
  }

  /**
   * C1 #397: a customer payment was reversed, so the sales it paid are owed again. Each sale whose
   * credit share earned (by this payment or a later one) gives those points back, and its credit
   * share waits again until the sale is paid. Refunds can't happen in between (a payment can't be
   * reversed once a sale it paid is refunded), so this undoes the earning exactly. Safe to call twice.
   */
  async takeBackForCreditReversal(
    tx: Tx,
    input: { tenantId: string; saleIds: readonly string[]; customerPaymentId: string; actorUserId: string | null; now?: Date },
  ): Promise<{ points: number }> {
    const { tenantId, customerPaymentId } = input;
    const now = input.now ?? new Date();
    let total = 0;
    for (const saleId of [...new Set(input.saleIds)].sort()) {
      const found = await tx.loyaltySale.findUnique({ where: { saleId } });
      if (!found || found.tenantId !== tenantId) continue;
      await this.loyalty.lockMember(tx, tenantId, found.memberId);
      const entries = await tx.loyaltyLedgerEntry.findMany({
        where: {
          tenantId,
          saleId,
          OR: [
            { dedupeKey: { startsWith: `earn:credit:${saleId}:` } },
            { dedupeKey: { startsWith: `earn_reversal:credit_refunded:${saleId}:` } },
            { dedupeKey: { startsWith: `earn_reversal:credit:${saleId}:` } },
          ],
        },
        select: { dedupeKey: true, points: true },
      });
      const byKey = new Map(entries.map((entry) => [entry.dedupeKey, entry.points]));
      // Each earning is keyed by the payment that earned it; its reversal carries the same id.
      const earnedBy = entries
        .filter((entry) => entry.dedupeKey.startsWith(`earn:credit:${saleId}:`))
        .map((entry) => entry.dedupeKey.slice(`earn:credit:${saleId}:`.length))
        .filter((paymentId) => !byKey.has(`earn_reversal:credit:${saleId}:${paymentId}`));
      if (earnedBy.length === 0) continue;

      const row = await tx.loyaltySale.findUniqueOrThrow({ where: { saleId } });
      let earned = 0;
      let takenBack = 0;
      for (const paymentId of earnedBy) {
        const points = byKey.get(`earn:credit:${saleId}:${paymentId}`) ?? 0;
        const refunded = Math.abs(byKey.get(`earn_reversal:credit_refunded:${saleId}:${paymentId}`) ?? 0);
        earned += points;
        takenBack += refunded;
        if (points - refunded > 0) {
          await this.loyalty.post(tx, {
            tenantId,
            memberId: row.memberId,
            kind: LoyaltyLedgerKind.earn_reversal,
            points: -(points - refunded),
            dedupeKey: `earn_reversal:credit:${saleId}:${paymentId}`,
            occurredAt: now,
            saleId,
            sourceId: customerPaymentId,
            branchId: row.branchId,
            actorUserId: input.actorUserId,
            reason: "Customer payment reversed",
          });
        }
        total += points - refunded;
      }
      const { baseCents } = await this.creditShare(tx, tenantId, saleId, row.eligibleAmount);
      await tx.loyaltySale.update({
        where: { tenantId_id: { tenantId, id: row.id } },
        data: {
          earningAmount: cents(Math.min(baseCents, toCents(row.earningAmount))),
          earnedPoints: Math.max(0, row.earnedPoints - earned),
          reversedPoints: Math.max(0, row.reversedPoints - takenBack),
        },
      });
    }
    return { points: -total };
  }

  /** What a credit sale earns on with its credit share held back, and once it is paid. */
  private async creditShare(tx: Tx, tenantId: string, saleId: string, eligibleAmount: Prisma.Decimal) {
    const sale = await tx.sale.findFirstOrThrow({
      where: { id: saleId, tenantId },
      select: { grandTotal: true, payments: { select: { method: true, amount: true } } },
    });
    const paidBy = (method: PaymentMethod) =>
      sale.payments
        .filter((payment) => payment.method === method)
        .reduce((sum, payment) => sum.add(payment.amount), new Prisma.Decimal(0));
    return paidCreditCents({
      eligibleCents: toCents(eligibleAmount),
      grandTotal: sale.grandTotal,
      creditTotal: paidBy(PaymentMethod.credit),
      pointsTotal: paidBy(PaymentMethod.loyalty_points),
    });
  }

  /**
   * Refreshes the member's 12-month spend and visits and applies the moves that happen at once:
   * up a tier as soon as they qualify, and, after a take-back, undoing an upgrade from the last
   * 30 days that the spend no longer supports. Downgrades wait for the monthly review.
   * Call with the member locked.
   */
  async refreshStanding(
    tx: Tx,
    tenantId: string,
    memberId: string,
    opts: { now: Date; saleId?: string | null; actorUserId?: string | null; afterTakeBack?: boolean },
  ): Promise<{ tierId: string | null; spend: Prisma.Decimal; visits: number }> {
    const member = await this.member(tx, tenantId, memberId);
    const { spend, visits } = await this.qualifying(tx, tenantId, memberId, opts.now);
    await tx.customerLoyalty.update({
      where: { tenantId_id: { tenantId, id: memberId } },
      data: { qualifyingSpend: spend, qualifyingVisits: visits },
    });
    if (member.status !== LoyaltyMemberStatus.active) return { tierId: member.tierId, spend, visits };

    const tiers = await tx.loyaltyTier.findMany({ where: { tenantId }, orderBy: { rank: "asc" } });
    const qualifies = qualifyingTier(tiers, spend, visits);
    if (!qualifies) return { tierId: member.tierId, spend, visits };
    const current = tiers.find((tier) => tier.id === member.tierId) ?? null;

    if (!current || qualifies.rank > current.rank) {
      await this.moveTier(tx, member, current, qualifies, {
        reason: current ? LoyaltyTierChangeReason.upgrade : LoyaltyTierChangeReason.enrolled,
        now: opts.now,
        heldUntil: addMonths(opts.now, QUALIFYING_MONTHS),
        saleId: opts.saleId ?? null,
        actorUserId: opts.actorUserId ?? null,
      });
      return { tierId: qualifies.id, spend, visits };
    }

    if (opts.afterTakeBack && qualifies.rank < current.rank) {
      const last = await tx.customerTierChange.findFirst({
        where: { tenantId, memberId },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      });
      const undoFrom = new Date(opts.now.getTime() - UPGRADE_UNDO_DAYS * 86_400_000);
      if (
        last &&
        last.reason === LoyaltyTierChangeReason.upgrade &&
        last.toTierId === current.id &&
        last.createdAt >= undoFrom
      ) {
        const before = tiers.find((tier) => tier.id === last.fromTierId) ?? null;
        const target = before && before.rank > qualifies.rank ? before : qualifies;
        // The tier they go back to keeps the hold it had before the upgrade.
        const reached = await tx.customerTierChange.findFirst({
          where: { tenantId, memberId, toTierId: target.id, createdAt: { lt: last.createdAt } },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          select: { createdAt: true },
        });
        const since = reached?.createdAt ?? member.enrolledAt;
        await this.moveTier(tx, member, current, target, {
          reason: LoyaltyTierChangeReason.refund_undo,
          now: opts.now,
          since,
          heldUntil: addMonths(since, QUALIFYING_MONTHS),
          saleId: opts.saleId ?? null,
          actorUserId: opts.actorUserId ?? null,
        });
        return { tierId: target.id, spend, visits };
      }
    }
    return { tierId: current.id, spend, visits };
  }

  /**
   * The monthly review for one member whose hold has ended: one step down when their spend no
   * longer supports the tier, at most once per calendar month. A hand-set tier still in force is
   * left alone. Call with the member locked.
   */
  async reviewDowngrade(tx: Tx, tenantId: string, memberId: string, now: Date): Promise<boolean> {
    const member = await this.member(tx, tenantId, memberId);
    if (member.status !== LoyaltyMemberStatus.active || !member.tierId) return false;
    if (member.tierHeldUntil && member.tierHeldUntil > now) return false;
    if (overrideActive(member, now)) return false;
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const already = await tx.customerTierChange.findFirst({
      where: { tenantId, memberId, reason: LoyaltyTierChangeReason.downgrade, createdAt: { gte: monthStart } },
      select: { id: true },
    });
    if (already) return false;
    const { tierId, spend, visits } = await this.refreshStanding(tx, tenantId, memberId, { now });
    if (tierId !== member.tierId) return false; // they went up instead
    const tiers = await tx.loyaltyTier.findMany({ where: { tenantId }, orderBy: { rank: "asc" } });
    const current = tiers.find((tier) => tier.id === member.tierId);
    const qualifies = qualifyingTier(tiers, spend, visits);
    if (!current || !qualifies || qualifies.rank >= current.rank) return false;
    const below = tierBelow(tiers, current);
    if (!below) return false;
    // One step per review: the lower tier is reviewed again next month, not held for a year.
    await this.moveTier(tx, member, current, below, {
      reason: LoyaltyTierChangeReason.downgrade,
      now,
      heldUntil: now,
      saleId: null,
      actorUserId: null,
    });
    return true;
  }

  /** Ends a hand-set tier whose end date has passed. Call with the member locked. */
  async endOverride(tx: Tx, tenantId: string, memberId: string, now: Date): Promise<boolean> {
    const member = await this.member(tx, tenantId, memberId);
    if (!member.overrideTierId || !member.overrideUntil || member.overrideUntil > now) return false;
    await tx.customerLoyalty.update({
      where: { tenantId_id: { tenantId, id: memberId } },
      data: { overrideTierId: null, overrideReason: null, overrideUntil: null, overrideBy: null },
    });
    await tx.customerTierChange.create({
      data: {
        tenantId,
        memberId,
        fromTierId: member.overrideTierId,
        toTierId: member.tierId,
        reason: LoyaltyTierChangeReason.override_ended,
        note: "The hand-set tier reached its end date.",
      },
    });
    return true;
  }

  /** Spend (eligible, net of refunds) and visits (local days with a sale) in the last 12 months. */
  private async qualifying(tx: Tx, tenantId: string, memberId: string, now: Date) {
    const from = addMonths(now, -QUALIFYING_MONTHS);
    const rows = await tx.loyaltySale.findMany({
      where: { tenantId, memberId, counted: true, soldAt: { gt: from, lte: now } },
      select: { soldAt: true, eligibleAmount: true, refundedEligibleAmount: true },
    });
    const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { timezone: true } });
    const zone = safeTimeZone(tenant?.timezone);
    const days = new Set<string>();
    let spend = new Prisma.Decimal(0);
    for (const row of rows) {
      spend = spend.add(row.eligibleAmount).sub(row.refundedEligibleAmount);
      days.add(businessDateKey(zone, row.soldAt));
    }
    return { spend, visits: days.size };
  }

  /** The tier a sale earns at: the hand-set one while it lasts, otherwise the one reached. */
  private async effectiveTier(tx: Tx, tenantId: string, member: CustomerLoyalty, now: Date) {
    const tierId = overrideActive(member, now) ? member.overrideTierId : member.tierId;
    if (!tierId) return null;
    return tx.loyaltyTier.findUnique({ where: { tenantId_id: { tenantId, id: tierId } } });
  }

  private async moveTier(
    tx: Tx,
    member: CustomerLoyalty,
    from: LoyaltyTier | null,
    to: LoyaltyTier,
    opts: {
      reason: LoyaltyTierChangeReason;
      now: Date;
      since?: Date;
      heldUntil: Date;
      saleId: string | null;
      actorUserId: string | null;
    },
  ) {
    await tx.customerLoyalty.update({
      where: { tenantId_id: { tenantId: member.tenantId, id: member.id } },
      data: { tierId: to.id, tierSince: opts.since ?? opts.now, tierHeldUntil: opts.heldUntil },
    });
    await tx.customerTierChange.create({
      data: {
        tenantId: member.tenantId,
        memberId: member.id,
        fromTierId: from?.id ?? null,
        toTierId: to.id,
        reason: opts.reason,
        saleId: opts.saleId,
        actorUserId: opts.actorUserId,
        createdAt: opts.now,
      },
    });
  }

  private member(tx: Tx, tenantId: string, memberId: string) {
    return tx.customerLoyalty.findUniqueOrThrow({ where: { tenantId_id: { tenantId, id: memberId } } });
  }
}

export function overrideActive(member: Pick<CustomerLoyalty, "overrideTierId" | "overrideUntil">, now: Date) {
  return Boolean(member.overrideTierId && (!member.overrideUntil || member.overrideUntil > now));
}
