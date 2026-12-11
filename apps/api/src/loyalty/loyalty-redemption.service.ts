import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { LoyaltyLedgerKind, LoyaltyMemberStatus, PaymentMethod, Prisma } from "@prisma/client";
import { createHash, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import type { LoyaltyRedemptionCodeView } from "@pharmaceylon/shared";
import { AuditService } from "../audit/audit.service";
import { PrismaService } from "../prisma/prisma.service";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { LoyaltyEarningService } from "./loyalty-earning.service";
import { pointsValue, redemptionLimits, toCents } from "./loyalty-math";
import { LoyaltyService } from "./loyalty.service";
import { LOYALTY_SMS_SENDERS, findSmsSender, mobileHint, type LoyaltySmsSender } from "./sms/loyalty-sms";

type Tx = Prisma.TransactionClient;

/** At most this many codes for one member in this many minutes, and one a minute. */
export const CODE_REQUESTS_PER_WINDOW = 3;
export const CODE_REQUEST_WINDOW_MINUTES = 15;
export const CODE_RESEND_SECONDS = 60;
/** A code checked at the counter stays good for the sale this long, even past its own expiry. */
export const VERIFIED_CODE_USE_MINUTES = 15;
/** Points given back on a refund whose own lot has already expired last this long. */
export const RETURNED_POINTS_GRACE_DAYS = 30;

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

function hashCode(id: string, code: string) {
  return createHash("sha256").update(`${id}:${code}`).digest("hex");
}

function sameHash(a: string, b: string) {
  const left = Buffer.from(a, "hex");
  const right = Buffer.from(b, "hex");
  return left.length === right.length && timingSafeEqual(left, right);
}

function newCode(length: number) {
  let code = "";
  for (let i = 0; i < length; i++) code += String(randomInt(10));
  return code;
}

type CodeRow = Prisma.LoyaltyRedemptionCodeGetPayload<{ include: { member: { select: { customerId: true } } } }>;

/**
 * C1 #397 phase 3b: spending points at an online counter, after the member reads back the code
 * sent to their mobile.
 *
 * 1. The counter asks for a code for a number of points. It goes to the member's mobile through
 *    the SMS provider the programme names (`./sms/loyalty-sms.ts`); with none set up nothing is
 *    sent and redemption stays off. Only a hash of the code is kept.
 * 2. The counter checks the code the customer reads out. Wrong tries count, and the code locks
 *    after the programme's limit.
 * 3. Checkout pays part of the bill as `loyalty_points` with the checked code, in the sale's own
 *    transaction: the points leave the ledger and the code is used up, or the sale doesn't post.
 *
 * A code belongs to the counter session that asked for it, so another till can't spend it. A
 * void or a refund gives spent points back as new lots that keep their old expiry date.
 *
 * Only this file, `loyalty.service.ts` and the services the lint allows write loyalty tables
 * (`check:loyalty-writes`).
 */
@Injectable()
export class LoyaltyRedemptionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly loyalty: LoyaltyService,
    private readonly earning: LoyaltyEarningService,
    private readonly audit: AuditService,
    @Optional() @Inject(LOYALTY_SMS_SENDERS) private readonly senders: readonly LoyaltySmsSender[] = [],
  ) {}

  /** Sends a one-time code to the member's mobile for spending up to `points`. */
  async requestCode(
    user: RequestUser,
    branchId: string,
    customerId: string,
    input: { points: number; terminalSession?: string },
  ): Promise<LoyaltyRedemptionCodeView> {
    const { tenantId } = user;
    const workSessionId = await this.counterSession(user, branchId, input.terminalSession);
    const program = await this.loyalty.getProgram(tenantId);
    if (!program.enabled) {
      throw new ConflictException({ code: "LOYALTY_PROGRAM_OFF", message: "The rewards programme is turned off." });
    }
    const sender = findSmsSender(this.senders, program.smsProvider);
    if (!sender) {
      throw new ConflictException({
        code: "LOYALTY_SMS_NOT_SET_UP",
        message: "Points can't be spent until an SMS provider is set up for the codes.",
      });
    }
    if (!Number.isInteger(input.points) || input.points < program.minRedeemPoints) {
      throw new BadRequestException({
        code: "LOYALTY_BELOW_MINIMUM",
        message: `At least ${program.minRedeemPoints} points must be spent at once.`,
        min: program.minRedeemPoints,
      });
    }
    const customer = await this.prisma.customer.findFirst({
      where: { tenantId, id: customerId },
      select: { phone: true, loyalty: { select: { id: true, status: true } } },
    });
    if (!customer) throw new NotFoundException("Customer not found");
    const member = customer.loyalty;
    if (!member) throw new NotFoundException({ code: "LOYALTY_NOT_MEMBER", message: "This customer is not a member." });
    if (member.status !== LoyaltyMemberStatus.active) {
      throw new ConflictException({ code: "LOYALTY_MEMBER_LEFT", message: "This customer has left the rewards programme." });
    }
    const phone = customer.phone?.trim();
    if (!phone) {
      throw new BadRequestException({
        code: "LOYALTY_MOBILE_REQUIRED",
        message: "Add the customer's mobile number before sending a code.",
      });
    }
    const tenant = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { displayName: true } });

    const code = newCode(program.smsCodeLength);
    const id = randomUUID();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + program.smsCodeTtlSeconds * 1000);
    const value = pointsValue(input.points, program.pointValue);

    await this.prisma.$transaction(async (tx) => {
      const locked = await this.loyalty.lockMember(tx, tenantId, member.id);
      if (locked.points_balance < input.points) {
        throw new ConflictException({
          code: "LOYALTY_INSUFFICIENT_POINTS",
          message: `Only ${Math.max(0, locked.points_balance)} points are available.`,
          available: Math.max(0, locked.points_balance),
        });
      }
      const recent = await tx.loyaltyRedemptionCode.findMany({
        where: { tenantId, memberId: member.id, createdAt: { gt: new Date(now.getTime() - CODE_REQUEST_WINDOW_MINUTES * MINUTE) } },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
      });
      const sinceLast = recent[0] ? now.getTime() - recent[0].createdAt.getTime() : Infinity;
      if (sinceLast < CODE_RESEND_SECONDS * 1000 || recent.length >= CODE_REQUESTS_PER_WINDOW) {
        const oldest = recent[recent.length - 1]?.createdAt.getTime() ?? now.getTime();
        const retryAfterSeconds =
          recent.length >= CODE_REQUESTS_PER_WINDOW
            ? Math.ceil((oldest + CODE_REQUEST_WINDOW_MINUTES * MINUTE - now.getTime()) / 1000)
            : Math.ceil((CODE_RESEND_SECONDS * 1000 - sinceLast) / 1000);
        throw new HttpException(
          {
            code: "LOYALTY_CODE_RATE_LIMIT",
            message: "Too many codes were sent to this customer. Wait a little before sending another.",
            retryAfterSeconds: Math.max(1, retryAfterSeconds),
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      // A new code replaces any earlier one that hasn't been used.
      await tx.loyaltyRedemptionCode.updateMany({
        where: { tenantId, memberId: member.id, usedAt: null, expiresAt: { gt: now } },
        data: { expiresAt: now },
      });
      await tx.loyaltyRedemptionCode.create({
        data: {
          id,
          tenantId,
          memberId: member.id,
          branchId,
          workSessionId,
          requestedBy: user.userId,
          points: input.points,
          pointValue: program.pointValue,
          codeHash: hashCode(id, code),
          sentToHint: mobileHint(phone),
          provider: sender.id,
          expiresAt,
          maxAttempts: program.smsCodeMaxAttempts,
        },
      });
      await this.audit.log(
        {
          tenantId,
          branchId,
          actorUserId: user.userId,
          eventName: "loyalty.redemption_code.sent",
          entityName: "customer_loyalty",
          entityId: member.id,
          payload: { codeId: id, points: input.points, provider: sender.id, workSessionId },
        },
        tx,
      );
    });

    const minutes = Math.max(1, Math.round(program.smsCodeTtlSeconds / 60));
    const message =
      `${tenant.displayName}: ${code} is your code to spend ${input.points} points ` +
      `(LKR ${value.toFixed(2)}). It expires in ${minutes} min. Only read it out at the pharmacy counter.`;
    try {
      const sent = await sender.send({ to: phone, message });
      if (sent.messageId) {
        await this.prisma.loyaltyRedemptionCode.update({
          where: { tenantId_id: { tenantId, id } },
          data: { providerMessageId: sent.messageId.slice(0, 128) },
        });
      }
    } catch {
      await this.prisma.loyaltyRedemptionCode.update({
        where: { tenantId_id: { tenantId, id } },
        data: { expiresAt: new Date() },
      });
      await this.audit.log({
        tenantId,
        branchId,
        actorUserId: user.userId,
        eventName: "loyalty.redemption_code.send_failed",
        entityName: "customer_loyalty",
        entityId: member.id,
        payload: { codeId: id, provider: sender.id },
      });
      throw new BadGatewayException({
        code: "LOYALTY_SMS_FAILED",
        message: "The code couldn't be sent. Check the number and try again.",
      });
    }

    return {
      codeId: id,
      points: input.points,
      value: value.toFixed(2),
      sentTo: mobileHint(phone),
      expiresAt: expiresAt.toISOString(),
      verified: false,
      attemptsLeft: program.smsCodeMaxAttempts,
      useBy: null,
    };
  }

  /** Checks the code the customer read out. Wrong tries are kept even though the call fails. */
  async verifyCode(
    user: RequestUser,
    branchId: string,
    customerId: string,
    codeId: string,
    input: { code: string; terminalSession?: string },
  ): Promise<LoyaltyRedemptionCodeView> {
    const { tenantId } = user;
    const workSessionId = await this.counterSession(user, branchId, input.terminalSession);
    const now = new Date();
    const outcome = await this.prisma.$transaction(async (tx) => {
      const row = await this.lockCode(tx, tenantId, codeId);
      if (!row || row.member.customerId !== customerId || row.branchId !== branchId || row.workSessionId !== workSessionId) {
        throw new NotFoundException({ code: "LOYALTY_CODE_NOT_FOUND", message: "No code was sent from this counter." });
      }
      if (row.usedAt) throw new ConflictException({ code: "LOYALTY_CODE_USED", message: "This code has already been used." });
      if (row.verifiedAt) return { row, wrong: false };
      if (row.expiresAt <= now) {
        throw new ConflictException({ code: "LOYALTY_CODE_EXPIRED", message: "This code has expired. Send a new one." });
      }
      if (row.attempts >= row.maxAttempts) {
        throw new ConflictException({ code: "LOYALTY_CODE_LOCKED", message: "Too many wrong tries. Send a new code." });
      }
      const typed = input.code.replace(/\s/g, "");
      if (!sameHash(hashCode(row.id, typed), row.codeHash)) {
        const updated = await tx.loyaltyRedemptionCode.update({
          where: { tenantId_id: { tenantId, id: row.id } },
          data: { attempts: { increment: 1 } },
          include: { member: { select: { customerId: true } } },
        });
        return { row: updated, wrong: true };
      }
      const updated = await tx.loyaltyRedemptionCode.update({
        where: { tenantId_id: { tenantId, id: row.id } },
        data: { verifiedAt: now },
        include: { member: { select: { customerId: true } } },
      });
      await this.audit.log(
        {
          tenantId,
          branchId,
          actorUserId: user.userId,
          eventName: "loyalty.redemption_code.verified",
          entityName: "customer_loyalty",
          entityId: row.memberId,
          payload: { codeId: row.id, points: row.points, attempts: row.attempts + 1 },
        },
        tx,
      );
      return { row: updated, wrong: false };
    });

    const attemptsLeft = Math.max(0, outcome.row.maxAttempts - outcome.row.attempts);
    if (outcome.wrong) {
      throw new BadRequestException(
        attemptsLeft > 0
          ? { code: "LOYALTY_CODE_WRONG", message: "That code isn't right.", attemptsLeft }
          : { code: "LOYALTY_CODE_LOCKED", message: "Too many wrong tries. Send a new code.", attemptsLeft: 0 },
      );
    }
    return this.view(outcome.row);
  }

  /**
   * Checkout: takes the points for the `loyalty_points` payment of a sale that was just written,
   * in its transaction, after its stock moved. Checks the code was verified at this counter for
   * this customer, that the amount is whole points, and the programme's limits.
   */
  async redeemAtCheckout(
    tx: Tx,
    input: {
      tenantId: string;
      branchId: string;
      saleId: string;
      customerId: string | null;
      workSessionId: string;
      codeId: string;
      amount: Prisma.Decimal;
      grandTotal: Prisma.Decimal;
      soldAt: Date;
      actorUserId: string;
    },
  ): Promise<{ points: number; balance: number }> {
    const { tenantId } = input;
    const now = new Date();
    const row = await this.lockCode(tx, tenantId, input.codeId);
    if (!row || !input.customerId || row.member.customerId !== input.customerId) {
      throw new BadRequestException({
        code: "LOYALTY_CODE_OTHER_CUSTOMER",
        message: "This points code was sent to a different customer.",
      });
    }
    if (row.branchId !== input.branchId || row.workSessionId !== input.workSessionId) {
      throw new BadRequestException({
        code: "LOYALTY_CODE_OTHER_COUNTER",
        message: "This points code was sent from another counter.",
      });
    }
    if (row.usedAt) throw new ConflictException({ code: "LOYALTY_CODE_USED", message: "This code has already been used." });
    if (!row.verifiedAt) {
      throw new BadRequestException({ code: "LOYALTY_CODE_NOT_VERIFIED", message: "Check the customer's code first." });
    }
    if (row.verifiedAt.getTime() + VERIFIED_CODE_USE_MINUTES * MINUTE < now.getTime()) {
      throw new ConflictException({ code: "LOYALTY_CODE_EXPIRED", message: "This code has expired. Send a new one." });
    }

    const valueCents = toCents(row.pointValue);
    const amountCents = toCents(input.amount);
    if (valueCents <= 0 || amountCents % valueCents !== 0) {
      throw new BadRequestException({
        code: "LOYALTY_POINTS_AMOUNT",
        message: `Points pay in steps of LKR ${row.pointValue.toFixed(2)}.`,
      });
    }
    const points = amountCents / valueCents;
    if (points > row.points) {
      throw new BadRequestException({
        code: "LOYALTY_POINTS_OVER_CODE",
        message: `The customer agreed to spend at most ${row.points} points with this code.`,
        max: row.points,
      });
    }

    const program = await this.loyalty.getProgram(tenantId, tx);
    if (!program.enabled) {
      throw new ConflictException({ code: "LOYALTY_PROGRAM_OFF", message: "The rewards programme is turned off." });
    }
    const member = await this.loyalty.lockMember(tx, tenantId, row.memberId);
    const eligibleCents = await this.earning.eligibleCentsForSale(tx, tenantId, input.saleId);
    const limits = redemptionLimits({
      balance: member.points_balance,
      billTotal: input.grandTotal,
      eligibleTotal: eligibleCents / 100,
      rules: { pointValue: row.pointValue, minRedeemPoints: program.minRedeemPoints, maxRedeemPercent: program.maxRedeemPercent },
    });
    if (points < limits.min || points > limits.max) {
      throw new ConflictException({
        code: "LOYALTY_REDEEM_LIMIT",
        message:
          limits.max === 0
            ? "Points can't be spent on this bill."
            : `Between ${limits.min} and ${limits.max} points can be spent on this bill.`,
        min: limits.min,
        max: limits.max,
      });
    }

    const posted = await this.loyalty.post(tx, {
      tenantId,
      memberId: row.memberId,
      kind: LoyaltyLedgerKind.redeem,
      points: -points,
      dedupeKey: `redeem:sale:${input.saleId}`,
      occurredAt: input.soldAt,
      saleId: input.saleId,
      sourceId: row.id,
      branchId: input.branchId,
      actorUserId: input.actorUserId,
    });
    await tx.loyaltyRedemptionCode.update({
      where: { tenantId_id: { tenantId, id: row.id } },
      data: { usedAt: now, saleId: input.saleId },
    });
    await this.audit.log(
      {
        tenantId,
        branchId: input.branchId,
        actorUserId: input.actorUserId,
        eventName: "loyalty.points_redeemed",
        entityName: "sale",
        entityId: input.saleId,
        payload: { memberId: row.memberId, codeId: row.id, points, amount: input.amount.toFixed(2) },
      },
      tx,
    );
    return { points, balance: posted.balance };
  }

  /** A void gives back every point the sale spent. */
  async giveBackForVoid(tx: Tx, input: { tenantId: string; saleId: string; actorUserId: string | null; now?: Date }) {
    const redeem = await this.redeemEntry(tx, input.tenantId, input.saleId);
    if (!redeem) return null;
    return this.giveBack(tx, {
      ...input,
      redeem,
      target: -redeem.points,
      keyPrefix: `redeem_reversal:void:${input.saleId}`,
      reason: "Sale voided",
    });
  }

  /**
   * A refund gives back points for the money it put back on `loyalty_points`, worked on the
   * running total so part refunds add up to everything spent. Call after the refund's payment
   * rows are written.
   */
  async giveBackForRefund(
    tx: Tx,
    input: { tenantId: string; saleId: string; goodsReturnId: string; actorUserId: string | null; now?: Date },
  ) {
    const redeem = await this.redeemEntry(tx, input.tenantId, input.saleId);
    if (!redeem) return null;
    const code = await tx.loyaltyRedemptionCode.findFirst({
      where: { tenantId: input.tenantId, saleId: input.saleId },
      select: { pointValue: true },
    });
    const payments = await tx.salePayment.findMany({
      where: { tenantId: input.tenantId, saleId: input.saleId, method: PaymentMethod.loyalty_points },
      select: { amount: true },
    });
    const paidCents = payments.filter((p) => p.amount.gt(0)).reduce((sum, p) => sum + toCents(p.amount), 0);
    const leftCents = payments.reduce((sum, p) => sum + toCents(p.amount), 0);
    const redeemed = -redeem.points;
    const valueCents = code ? toCents(code.pointValue) : paidCents / Math.max(1, redeemed);
    const target =
      leftCents <= 0 ? redeemed : Math.min(redeemed, Math.floor((paidCents - leftCents) / Math.max(1, valueCents)));
    return this.giveBack(tx, {
      tenantId: input.tenantId,
      saleId: input.saleId,
      actorUserId: input.actorUserId,
      now: input.now,
      redeem,
      target,
      sourceReturnId: input.goodsReturnId,
      keyPrefix: `redeem_reversal:return:${input.goodsReturnId}`,
      reason: "Items refunded",
    });
  }

  /**
   * Brings the points given back for a sale up to `target`, as one new lot per lot the points
   * came from, latest expiry first. Each keeps its old expiry date, or gets a short grace when
   * that date has passed, so a refund never hands back points that are already dead.
   */
  private async giveBack(
    tx: Tx,
    input: {
      tenantId: string;
      saleId: string;
      actorUserId: string | null;
      now?: Date;
      redeem: { id: string; memberId: string; branchId: string | null };
      target: number;
      keyPrefix: string;
      reason: string;
      sourceReturnId?: string;
    },
  ): Promise<{ memberId: string; points: number; balance: number }> {
    const { tenantId, redeem } = input;
    const now = input.now ?? new Date();
    const locked = await this.loyalty.lockMember(tx, tenantId, redeem.memberId);
    const given = await tx.loyaltyLedgerEntry.findMany({
      where: { tenantId, memberId: redeem.memberId, saleId: input.saleId, kind: LoyaltyLedgerKind.redeem_reversal },
      select: { points: true, sourceId: true },
    });
    const givenByLot = new Map<string, number>();
    for (const row of given) {
      if (row.sourceId) givenByLot.set(row.sourceId, (givenByLot.get(row.sourceId) ?? 0) + row.points);
    }
    const already = given.reduce((sum, row) => sum + row.points, 0);
    let need = Math.max(0, input.target - already);
    let balance = locked.points_balance;
    if (need === 0) return { memberId: redeem.memberId, points: 0, balance };

    const allocations = await tx.loyaltyPointAllocation.findMany({
      where: { tenantId, debitEntryId: redeem.id },
      select: { lotEntryId: true, points: true, lot: { select: { expiresAt: true } } },
    });
    allocations.sort(
      (a, b) => (b.lot.expiresAt?.getTime() ?? 0) - (a.lot.expiresAt?.getTime() ?? 0) || a.lotEntryId.localeCompare(b.lotEntryId),
    );
    let points = 0;
    for (const allocation of allocations) {
      if (need === 0) break;
      const open = allocation.points - (givenByLot.get(allocation.lotEntryId) ?? 0);
      if (open <= 0) continue;
      const take = Math.min(open, need);
      const lotExpiry = allocation.lot.expiresAt;
      const expiresAt =
        lotExpiry && lotExpiry > now ? lotExpiry : new Date(now.getTime() + RETURNED_POINTS_GRACE_DAYS * DAY);
      const posted = await this.loyalty.post(tx, {
        tenantId,
        memberId: redeem.memberId,
        kind: LoyaltyLedgerKind.redeem_reversal,
        points: take,
        dedupeKey: `${input.keyPrefix}:${allocation.lotEntryId}`,
        occurredAt: now,
        expiresAt,
        saleId: input.saleId,
        sourceId: allocation.lotEntryId,
        branchId: redeem.branchId,
        actorUserId: input.actorUserId,
        reason: input.reason,
      });
      if (!posted.replayed) points += take;
      balance = posted.balance;
      need -= take;
    }
    return { memberId: redeem.memberId, points, balance };
  }

  private redeemEntry(tx: Tx, tenantId: string, saleId: string) {
    return tx.loyaltyLedgerEntry.findUnique({
      where: { tenantId_dedupeKey: { tenantId, dedupeKey: `redeem:sale:${saleId}` } },
      select: { id: true, memberId: true, branchId: true, points: true },
    });
  }

  /** The code row, locked for the rest of the transaction so two checks can't race. */
  private async lockCode(tx: Tx, tenantId: string, codeId: string): Promise<CodeRow | null> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "loyalty_redemption_code"
       WHERE "tenant_id" = ${tenantId}::uuid AND "id" = ${codeId}::uuid
       FOR UPDATE`;
    if (rows.length === 0) return null;
    return tx.loyaltyRedemptionCode.findUnique({
      where: { tenantId_id: { tenantId, id: codeId } },
      include: { member: { select: { customerId: true } } },
    });
  }

  /**
   * The caller's open counter session at this branch: the PIN sign-in's own, or the one the
   * desktop names in `x-terminal-session`. Points are spent only at an online counter.
   */
  private async counterSession(user: RequestUser, branchId: string, terminalSession?: string): Promise<string> {
    if (user.counter) {
      if (user.counter.branchId !== branchId) {
        throw new ForbiddenException({ code: "LOYALTY_COUNTER_ONLY", message: "Points are spent at this branch's counter." });
      }
      return user.counter.workSessionId;
    }
    if (!terminalSession) {
      throw new ForbiddenException({
        code: "LOYALTY_COUNTER_ONLY",
        message: "Points can only be spent at an online counter.",
      });
    }
    const session = await this.prisma.terminalStaffSession.findFirst({
      where: { tenantId: user.tenantId, branchId, id: terminalSession, staffUserId: user.userId, closedAt: null },
      select: { id: true },
    });
    if (!session) {
      throw new ForbiddenException({ code: "LOYALTY_COUNTER_ONLY", message: "Points can only be spent at an online counter." });
    }
    return session.id;
  }

  private view(row: CodeRow): LoyaltyRedemptionCodeView {
    return {
      codeId: row.id,
      points: row.points,
      value: pointsValue(row.points, row.pointValue).toFixed(2),
      sentTo: row.sentToHint,
      expiresAt: row.expiresAt.toISOString(),
      verified: row.verifiedAt !== null,
      attemptsLeft: Math.max(0, row.maxAttempts - row.attempts),
      useBy: row.verifiedAt ? new Date(row.verifiedAt.getTime() + VERIFIED_CODE_USE_MINUTES * MINUTE).toISOString() : null,
    };
  }
}
