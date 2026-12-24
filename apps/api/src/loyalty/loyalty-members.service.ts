import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  LoyaltyLedgerKind,
  LoyaltyMemberStatus,
  LoyaltyTierChangeReason,
  Prisma,
  RoleName,
  type CustomerLoyalty,
  type LoyaltyTier,
} from "@prisma/client";
import {
  LOYALTY_CONSENT_TEXT,
  LOYALTY_EXPIRING_DAYS,
  LOYALTY_LAPSING_DAYS,
  type CustomerLoyaltyResponse,
  type LoyaltyLedgerKindName,
  type LoyaltyLedgerPage,
  type LoyaltyMemberBadge,
  type LoyaltyMemberCounts,
  type LoyaltyMemberSummary,
  type LoyaltyReport,
  type LoyaltySettings,
  type LoyaltyTierChangeItem,
  type LoyaltyTierChangeReasonName,
  type LoyaltyTierRef,
} from "@pharmaceylon/shared";
import { AuditService } from "../audit/audit.service";
import { businessDateKey, safeTimeZone, startOfBusinessDay } from "../common/business-date.util";
import { PrismaService } from "../prisma/prisma.service";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { LoyaltyEarningService, QUALIFYING_MONTHS, overrideActive } from "./loyalty-earning.service";
import { addMonths, expiryFor, nextTierProgress, pointsValue, toCents } from "./loyalty-math";
import { LoyaltyService } from "./loyalty.service";
import type { AdjustPointsDto, EnrolMemberDto, LeaveProgrammeDto, SetTierOverrideDto } from "./dto/loyalty-member.dto";
import type { LoyaltySettingsDto } from "./dto/loyalty-settings.dto";

type Tx = Prisma.TransactionClient;

/** Points expiring within this many days show as "expiring soon". */
export const EXPIRING_SOON_DAYS = LOYALTY_EXPIRING_DAYS;
/** The furthest ahead an owner's hand-set tier may run. */
export const OVERRIDE_MAX_MONTHS = 24;
/** A member with no sale in this many days counts as lapsing on the loyalty report. */
export const LAPSING_DAYS = LOYALTY_LAPSING_DAYS;
/** How many months the report's points-by-month chart covers. */
export const REPORT_MONTHS = 6;
/** The most tier moves the report lists; the counts cover them all. */
export const REPORT_TIER_MOVES = 20;
/** Reasons a tier moved down; every other move except joining and leaving went up or sideways. */
const DOWNWARD = new Set<LoyaltyTierChangeReason>([
  LoyaltyTierChangeReason.downgrade,
  LoyaltyTierChangeReason.refund_undo,
]);

/** The most points one adjustment may add or remove. */
export const ADJUST_MAX_POINTS = 1_000_000;
/** The longest Idempotency-Key header a correction accepts (the ledger key is at most 160). */
const ADJUST_REQUEST_KEY_MAX = 120;

const money = (value: Prisma.Decimal | number) => new Prisma.Decimal(value).toFixed(2);
const iso = (value: Date | null | undefined) => (value ? value.toISOString() : null);
const tierRef = (tier: Pick<LoyaltyTier, "id" | "name" | "rank">): LoyaltyTierRef => ({
  id: tier.id,
  name: tier.name,
  rank: tier.rank,
});

/**
 * C1 #397 phase 3: what the customer page, the counter and Settings › Customer loyalty read and
 * change: membership, the points ledger, adjustments, the owner's hand-set tier, the programme
 * settings and the loyalty report.
 *
 * Points still move only through `LoyaltyService.post`, with the member row locked. This file
 * writes the membership row and the tier history (`check:loyalty-writes`).
 */
@Injectable()
export class LoyaltyMembersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly loyalty: LoyaltyService,
    private readonly earning: LoyaltyEarningService,
    private readonly audit: AuditService,
  ) {}

  // ── Reading ────────────────────────────────────────────────────────────────

  async forCustomer(tenantId: string, customerId: string, now = new Date()): Promise<CustomerLoyaltyResponse> {
    const customer = await this.customer(tenantId, customerId);
    const [program, tiers, member] = await Promise.all([
      this.loyalty.getProgram(tenantId),
      this.loyalty.listTiers(tenantId),
      this.prisma.customerLoyalty.findFirst({ where: { tenantId, customerId } }),
    ]);
    return {
      programEnabled: program.enabled,
      consentText: LOYALTY_CONSENT_TEXT,
      hasMobile: Boolean(customer.phone?.trim()),
      member: member ? await this.summary(tenantId, member, now) : null,
      creditEarnsWhenPaid: program.creditEarnsWhenPaid,
      program: {
        pointValue: new Prisma.Decimal(program.pointValue).toFixed(2),
        minRedeemPoints: program.minRedeemPoints,
        maxRedeemPercent: program.maxRedeemPercent,
        smsReady: program.smsProvider !== null,
        codeLength: program.smsCodeLength,
        codeMinutes: Math.round(program.smsCodeTtlSeconds / 60),
        pointsPerSpendUnit: program.pointsPerSpendUnit,
        spendUnit: money(program.spendUnit),
        tiers: [...tiers]
          .sort((a, b) => a.rank - b.rank)
          .map((tier) => ({
            ...tierRef(tier),
            memberDiscountPercent: money(tier.memberDiscountPercent),
            freeDelivery: tier.freeDelivery,
            priority: tier.priority,
          })),
      },
    };
  }

  async summary(tenantId: string, member: CustomerLoyalty, now = new Date()): Promise<LoyaltyMemberSummary> {
    const [program, tiers] = await Promise.all([
      this.loyalty.getProgram(tenantId),
      this.loyalty.listTiers(tenantId),
    ]);
    const active = member.status === LoyaltyMemberStatus.active;
    const reached = tiers.find((tier) => tier.id === member.tierId) ?? null;
    const overrideTier =
      active && overrideActive(member, now) ? tiers.find((tier) => tier.id === member.overrideTierId) ?? null : null;
    const inForce = active ? overrideTier ?? reached : null;

    const soon = new Date(now.getTime() + EXPIRING_SOON_DAYS * 86_400_000);
    const [expiring, firstExpiry, counted] = await Promise.all([
      this.prisma.loyaltyLedgerEntry.aggregate({
        where: { tenantId, memberId: member.id, remainingPoints: { gt: 0 }, expiresAt: { gt: now, lte: soon } },
        _sum: { remainingPoints: true },
      }),
      this.prisma.loyaltyLedgerEntry.findFirst({
        where: { tenantId, memberId: member.id, remainingPoints: { gt: 0 }, expiresAt: { gt: now, lte: soon } },
        orderBy: { expiresAt: "asc" },
        select: { expiresAt: true },
      }),
      this.prisma.loyaltySale.count({
        where: { tenantId, memberId: member.id, counted: true, soldAt: { gt: addMonths(now, -QUALIFYING_MONTHS), lte: now } },
      }),
    ]);
    const [takenBy, enrolBranch] = await Promise.all([
      this.prisma.appUser.findFirst({
        where: { tenantId, id: member.enrolledBy },
        select: { id: true, fullName: true },
      }),
      member.enrolledBranchId
        ? this.prisma.branch.findFirst({
            where: { tenantId, id: member.enrolledBranchId },
            select: { id: true, name: true },
          })
        : null,
    ]);
    const expiringPoints = expiring._sum.remainingPoints ?? 0;
    const next = active ? nextTierProgress(tiers, reached, member.qualifyingSpend, member.qualifyingVisits) : null;

    return {
      memberId: member.id,
      customerId: member.customerId,
      status: member.status,
      enrolledAt: member.enrolledAt.toISOString(),
      consentAt: member.consentAt.toISOString(),
      leftAt: iso(member.leftAt),
      tier: inForce ? tierRef(inForce) : null,
      reachedTier: active && reached ? tierRef(reached) : null,
      tierSince: active ? iso(member.tierSince) : null,
      tierHeldUntil: active ? iso(member.tierHeldUntil) : null,
      override: overrideTier
        ? { tier: tierRef(overrideTier), reason: member.overrideReason ?? "", until: iso(member.overrideUntil) }
        : null,
      perks: inForce
        ? {
            earnMultiplier: inForce.earnMultiplier.toFixed(2),
            memberDiscountPercent: inForce.memberDiscountPercent.toFixed(2),
            freeDelivery: inForce.freeDelivery,
            priority: inForce.priority,
          }
        : null,
      pointsBalance: member.pointsBalance,
      pointsValue: money(pointsValue(Math.max(0, member.pointsBalance), program.pointValue)),
      expiringSoon:
        expiringPoints > 0 && firstExpiry?.expiresAt
          ? { points: expiringPoints, firstOn: firstExpiry.expiresAt.toISOString() }
          : null,
      qualifyingSpend: money(member.qualifyingSpend),
      qualifyingVisits: member.qualifyingVisits,
      averageBasket: counted > 0 ? money(new Prisma.Decimal(member.qualifyingSpend).div(counted)) : null,
      nextTier: next
        ? { tier: tierRef(next.tier), spendLeft: money(next.spendLeft), visitsLeft: next.visitsLeft }
        : null,
      consent: { text: member.consentText, takenBy, branch: enrolBranch },
    };
  }

  /** Tier history, newest first: enrolment, upgrades and downgrades, hand-set tiers, leaving. */
  async tierHistory(tenantId: string, customerId: string): Promise<{ items: LoyaltyTierChangeItem[] }> {
    const member = await this.requireMember(tenantId, customerId);
    const rows = await this.prisma.customerTierChange.findMany({
      where: { tenantId, memberId: member.id },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 50,
      select: {
        id: true,
        createdAt: true,
        reason: true,
        note: true,
        fromTier: { select: { id: true, name: true, rank: true } },
        toTier: { select: { id: true, name: true, rank: true } },
        sale: { select: { id: true, invoiceNo: true } },
        actor: { select: { id: true, fullName: true } },
      },
    });
    return {
      items: rows.map((row) => ({
        id: row.id,
        occurredAt: row.createdAt.toISOString(),
        from: row.fromTier,
        to: row.toTier,
        reason: row.reason as LoyaltyTierChangeReasonName,
        note: row.note,
        sale: row.sale,
        actor: row.actor,
      })),
    };
  }

  /** The tier badge and balance for a page of the customer directory. */
  async badges(
    tenantId: string,
    customerIds: string[],
    now = new Date(),
  ): Promise<{ programEnabled: boolean; items: LoyaltyMemberBadge[] }> {
    const ids = [...new Set(customerIds)].slice(0, 100);
    const { enabled: programEnabled } = await this.loyalty.getProgram(tenantId);
    if (ids.length === 0) return { programEnabled, items: [] };
    const [members, tiers] = await Promise.all([
      this.prisma.customerLoyalty.findMany({ where: { tenantId, customerId: { in: ids } } }),
      this.loyalty.listTiers(tenantId),
    ]);
    return {
      programEnabled,
      items: members.map((member) => {
        const active = member.status === LoyaltyMemberStatus.active;
        const tierId = active ? (overrideActive(member, now) ? member.overrideTierId : member.tierId) : null;
        const tier = tiers.find((row) => row.id === tierId) ?? null;
        return {
          customerId: member.customerId,
          status: member.status,
          tier: tier ? tierRef(tier) : null,
          pointsBalance: member.pointsBalance,
          priority: tier?.priority ?? false,
          qualifyingSpend: new Prisma.Decimal(member.qualifyingSpend).toFixed(2),
        };
      }),
    };
  }

  /** Active members in all and by the tier in force, for the rewards filter and Settings. */
  async memberCounts(tenantId: string, now = new Date()): Promise<LoyaltyMemberCounts> {
    const members = await this.prisma.customerLoyalty.findMany({
      where: { tenantId, status: LoyaltyMemberStatus.active },
      select: { tierId: true, overrideTierId: true, overrideUntil: true },
    });
    return {
      members: members.length,
      byTier: [...countByTier(members, now)].map(([tierId, count]) => ({ tierId, members: count })),
    };
  }

  async ledger(
    tenantId: string,
    customerId: string,
    opts: { page?: number; pageSize?: number } = {},
  ): Promise<LoyaltyLedgerPage> {
    const member = await this.requireMember(tenantId, customerId);
    const pageSize = Math.min(Math.max(Math.trunc(opts.pageSize ?? 25) || 25, 1), 100);
    const page = Math.max(Math.trunc(opts.page ?? 1) || 1, 1);
    const where = { tenantId, memberId: member.id };
    const [rows, total] = await Promise.all([
      this.prisma.loyaltyLedgerEntry.findMany({
        where,
        orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          kind: true,
          points: true,
          remainingPoints: true,
          occurredAt: true,
          expiresAt: true,
          reason: true,
          sale: { select: { id: true, invoiceNo: true } },
          branch: { select: { id: true, name: true } },
          actor: { select: { id: true, fullName: true } },
        },
      }),
      this.prisma.loyaltyLedgerEntry.count({ where }),
    ]);
    return {
      items: rows.map((row) => ({
        id: row.id,
        kind: row.kind as LoyaltyLedgerKindName,
        points: row.points,
        remainingPoints: row.remainingPoints,
        occurredAt: row.occurredAt.toISOString(),
        expiresAt: iso(row.expiresAt),
        sale: row.sale,
        branch: row.branch,
        actor: row.actor,
        reason: row.reason,
      })),
      total,
      page,
      pageSize,
    };
  }

  // ── Membership ─────────────────────────────────────────────────────────────

  /**
   * Signs a customer up, with their mobile number and the consent wording they agreed to. Sales
   * from the last 12 months set the starting tier; they earn no points. A customer who left may
   * join again; their earlier points stay ended.
   */
  async enrol(user: RequestUser, customerId: string, dto: EnrolMemberDto, now = new Date()) {
    const { tenantId } = user;
    if (dto.consentText !== LOYALTY_CONSENT_TEXT) {
      throw new BadRequestException({
        code: "LOYALTY_CONSENT_MISMATCH",
        message: "The customer must agree to the current rewards wording.",
      });
    }
    const customer = await this.customer(tenantId, customerId);
    if (!customer.isActive) {
      throw new ConflictException({ code: "CUSTOMER_INACTIVE", message: "This customer record is deactivated." });
    }
    if (!customer.phone?.trim()) {
      throw new BadRequestException({
        code: "LOYALTY_MOBILE_REQUIRED",
        message: "Add the customer's mobile number before signing them up.",
      });
    }
    const branchId = user.counter?.branchId ?? dto.branchId ?? null;

    const memberId = await this.prisma.$transaction(async (tx) => {
      const program = await this.loyalty.ensureProgram(tx, tenantId, user.userId);
      if (!program.enabled) {
        throw new ConflictException({
          code: "LOYALTY_PROGRAM_OFF",
          message: "Customer rewards are turned off in Settings.",
        });
      }
      const existing = await tx.customerLoyalty.findFirst({ where: { tenantId, customerId } });
      let id: string;
      if (existing) {
        await this.loyalty.lockMember(tx, tenantId, existing.id);
        const locked = await tx.customerLoyalty.findUniqueOrThrow({
          where: { tenantId_id: { tenantId, id: existing.id } },
        });
        if (locked.status === LoyaltyMemberStatus.active) {
          throw new ConflictException({ code: "LOYALTY_ALREADY_MEMBER", message: "This customer is already a member." });
        }
        await tx.customerLoyalty.update({
          where: { tenantId_id: { tenantId, id: existing.id } },
          data: {
            status: LoyaltyMemberStatus.active,
            enrolledAt: now,
            enrolledBy: user.userId,
            enrolledBranchId: branchId,
            consentText: dto.consentText,
            consentAt: now,
            leftAt: null,
            leftBy: null,
            tierId: null,
            tierSince: null,
            tierHeldUntil: null,
          },
        });
        id = existing.id;
      } else {
        try {
          const created = await tx.customerLoyalty.create({
            data: {
              tenantId,
              customerId,
              enrolledAt: now,
              enrolledBy: user.userId,
              enrolledBranchId: branchId,
              consentText: dto.consentText,
              consentAt: now,
            },
          });
          id = created.id;
        } catch (error) {
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
            throw new ConflictException({ code: "LOYALTY_ALREADY_MEMBER", message: "This customer is already a member." });
          }
          throw error;
        }
        await this.loyalty.lockMember(tx, tenantId, id);
      }
      const counted = await this.earning.countPastSales(tx, {
        tenantId,
        memberId: id,
        customerId,
        actorUserId: user.userId,
        now,
      });
      await this.audit.log(
        {
          tenantId,
          branchId,
          actorUserId: user.userId,
          eventName: existing ? "loyalty.member.rejoined" : "loyalty.member.enrolled",
          entityName: "customer_loyalty",
          entityId: id,
          payload: { customerId, pastSalesCounted: counted.sales, tierId: counted.tierId },
        },
        tx,
      );
      // Points brought over from the old system wait for consent; joining gives it (OB1 C3).
      const openingPoints = await this.loyalty.postOpeningPoints(tx, {
        tenantId,
        customerId,
        actorUserId: user.userId,
        branchId,
        now,
      });
      if (openingPoints > 0) {
        await this.audit.log(
          {
            tenantId,
            branchId,
            actorUserId: user.userId,
            eventName: "loyalty.opening_points_posted",
            entityName: "customer_loyalty",
            entityId: id,
            payload: { customerId, points: openingPoints },
          },
          tx,
        );
      }
      return id;
    });
    return this.summaryById(tenantId, memberId, now);
  }

  /** Ends membership: the points and the tier end; the customer's purchase history stays. */
  async leave(user: RequestUser, customerId: string, dto: LeaveProgrammeDto, now = new Date()) {
    const { tenantId } = user;
    const member = await this.requireMember(tenantId, customerId);
    await this.prisma.$transaction(async (tx) => {
      const locked = await this.loyalty.lockMember(tx, tenantId, member.id);
      if (locked.status !== LoyaltyMemberStatus.active) {
        throw new ConflictException({ code: "LOYALTY_NOT_MEMBER", message: "This customer is not a member." });
      }
      const current = await tx.customerLoyalty.findUniqueOrThrow({
        where: { tenantId_id: { tenantId, id: member.id } },
      });
      const reason = dto.reason?.trim() || "Left the rewards programme";
      if (current.pointsBalance > 0) {
        await this.loyalty.post(tx, {
          tenantId,
          memberId: member.id,
          kind: LoyaltyLedgerKind.adjust,
          points: -current.pointsBalance,
          dedupeKey: `leave:${member.id}:${now.getTime()}`,
          occurredAt: now,
          branchId: user.counter?.branchId ?? null,
          actorUserId: user.userId,
          reason,
        });
      }
      const fromTierId = overrideActive(current, now) ? current.overrideTierId : current.tierId;
      await tx.customerLoyalty.update({
        where: { tenantId_id: { tenantId, id: member.id } },
        data: {
          status: LoyaltyMemberStatus.left,
          leftAt: now,
          leftBy: user.userId,
          tierId: null,
          tierSince: null,
          tierHeldUntil: null,
          overrideTierId: null,
          overrideReason: null,
          overrideUntil: null,
          overrideBy: null,
        },
      });
      await tx.customerTierChange.create({
        data: {
          tenantId,
          memberId: member.id,
          fromTierId,
          toTierId: null,
          reason: LoyaltyTierChangeReason.left,
          note: reason,
          actorUserId: user.userId,
          createdAt: now,
        },
      });
      await this.audit.log(
        {
          tenantId,
          branchId: user.counter?.branchId ?? null,
          actorUserId: user.userId,
          eventName: "loyalty.member.left",
          entityName: "customer_loyalty",
          entityId: member.id,
          payload: { customerId, pointsEnded: Math.max(0, current.pointsBalance), reason },
        },
        tx,
      );
    });
    return this.summaryById(tenantId, member.id, now);
  }

  /** A manager's or owner's correction. Added points expire like earned ones. */
  async adjust(
    user: RequestUser,
    customerId: string,
    dto: AdjustPointsDto,
    now = new Date(),
    idempotencyKey?: string,
  ) {
    const { tenantId } = user;
    const requestKey = adjustRequestKey(dto.requestId, idempotencyKey);
    if (!Number.isInteger(dto.points) || dto.points === 0 || Math.abs(dto.points) > ADJUST_MAX_POINTS) {
      throw new BadRequestException({
        code: "LOYALTY_ADJUST_POINTS",
        message: `Points must be a whole number between 1 and ${ADJUST_MAX_POINTS}, added or removed.`,
      });
    }
    const reason = dto.reason.trim();
    const member = await this.requireMember(tenantId, customerId);
    const result = await this.prisma.$transaction(async (tx) => {
      const locked = await this.loyalty.lockMember(tx, tenantId, member.id);
      if (locked.status !== LoyaltyMemberStatus.active) {
        throw new ConflictException({ code: "LOYALTY_NOT_MEMBER", message: "This customer is not a member." });
      }
      const dedupeKey = `adjust:${requestKey}`;
      const replay = await tx.loyaltyLedgerEntry.findUnique({
        where: { tenantId_dedupeKey: { tenantId, dedupeKey } },
        select: { memberId: true, points: true, reason: true },
      });
      if (replay && replay.memberId !== member.id) {
        throw new ConflictException({ code: "LOYALTY_REQUEST_REUSED", message: "That request id was used for another member." });
      }
      if (replay && (replay.points !== dto.points || (replay.reason ?? "") !== reason)) {
        throw new ConflictException({
          code: "LOYALTY_REQUEST_REUSED",
          message: "That request id was already used for a different correction.",
        });
      }
      if (!replay && dto.points < 0 && locked.points_balance + dto.points < 0) {
        throw new ConflictException({
          code: "LOYALTY_ADJUST_BELOW_ZERO",
          message: `Only ${Math.max(0, locked.points_balance)} points can be removed.`,
          available: Math.max(0, locked.points_balance),
        });
      }
      const program = await this.loyalty.getProgram(tenantId, tx);
      const posted = await this.loyalty.post(tx, {
        tenantId,
        memberId: member.id,
        kind: LoyaltyLedgerKind.adjust,
        points: dto.points,
        dedupeKey,
        occurredAt: now,
        expiresAt: dto.points > 0 ? expiryFor(now, program.expiryMonths) : null,
        branchId: user.counter?.branchId ?? null,
        actorUserId: user.userId,
        reason,
      });
      if (!posted.replayed) {
        await this.audit.log(
          {
            tenantId,
            actorUserId: user.userId,
            eventName: "loyalty.points.adjusted",
            entityName: "customer_loyalty",
            entityId: member.id,
            payload: { customerId, points: dto.points, reason, balance: posted.balance, entryId: posted.entry.id },
          },
          tx,
        );
      }
      return posted;
    });
    return { entryId: result.entry.id, replayed: result.replayed, member: await this.summaryById(tenantId, member.id, now) };
  }

  /** The owner sets a tier by hand, with a reason and an end date. Only the owner may. */
  async setOverride(user: RequestUser, customerId: string, dto: SetTierOverrideDto, now = new Date()) {
    this.requireOwner(user);
    const { tenantId } = user;
    const until = new Date(dto.until);
    if (Number.isNaN(until.getTime()) || until <= now || until > addMonths(now, OVERRIDE_MAX_MONTHS)) {
      throw new BadRequestException({
        code: "LOYALTY_OVERRIDE_UNTIL",
        message: `The end date must be in the future and within ${OVERRIDE_MAX_MONTHS} months.`,
      });
    }
    const reason = dto.reason.trim();
    const member = await this.requireMember(tenantId, customerId);
    await this.prisma.$transaction(async (tx) => {
      const locked = await this.loyalty.lockMember(tx, tenantId, member.id);
      if (locked.status !== LoyaltyMemberStatus.active) {
        throw new ConflictException({ code: "LOYALTY_NOT_MEMBER", message: "This customer is not a member." });
      }
      const tier = await tx.loyaltyTier.findUnique({ where: { tenantId_id: { tenantId, id: dto.tierId } } });
      if (!tier) throw new NotFoundException({ code: "LOYALTY_TIER_NOT_FOUND", message: "That tier no longer exists." });
      const current = await tx.customerLoyalty.findUniqueOrThrow({
        where: { tenantId_id: { tenantId, id: member.id } },
      });
      const fromTierId = overrideActive(current, now) ? current.overrideTierId : current.tierId;
      await tx.customerLoyalty.update({
        where: { tenantId_id: { tenantId, id: member.id } },
        data: { overrideTierId: tier.id, overrideReason: reason, overrideUntil: until, overrideBy: user.userId },
      });
      await tx.customerTierChange.create({
        data: {
          tenantId,
          memberId: member.id,
          fromTierId,
          toTierId: tier.id,
          reason: LoyaltyTierChangeReason.override,
          note: reason,
          actorUserId: user.userId,
          createdAt: now,
        },
      });
      await this.audit.log(
        {
          tenantId,
          actorUserId: user.userId,
          eventName: "loyalty.tier.overridden",
          entityName: "customer_loyalty",
          entityId: member.id,
          payload: { customerId, fromTierId, toTierId: tier.id, until: until.toISOString(), reason },
        },
        tx,
      );
    });
    return this.summaryById(tenantId, member.id, now);
  }

  /** The owner ends a hand-set tier early; the member goes back to the tier they reached. */
  async clearOverride(user: RequestUser, customerId: string, now = new Date()) {
    this.requireOwner(user);
    const { tenantId } = user;
    const member = await this.requireMember(tenantId, customerId);
    await this.prisma.$transaction(async (tx) => {
      await this.loyalty.lockMember(tx, tenantId, member.id);
      const current = await tx.customerLoyalty.findUniqueOrThrow({
        where: { tenantId_id: { tenantId, id: member.id } },
      });
      if (!current.overrideTierId) return;
      await tx.customerLoyalty.update({
        where: { tenantId_id: { tenantId, id: member.id } },
        data: { overrideTierId: null, overrideReason: null, overrideUntil: null, overrideBy: null },
      });
      await tx.customerTierChange.create({
        data: {
          tenantId,
          memberId: member.id,
          fromTierId: current.overrideTierId,
          toTierId: current.tierId,
          reason: LoyaltyTierChangeReason.override_ended,
          note: "Ended by the owner.",
          actorUserId: user.userId,
          createdAt: now,
        },
      });
      await this.audit.log(
        {
          tenantId,
          actorUserId: user.userId,
          eventName: "loyalty.tier.override_ended",
          entityName: "customer_loyalty",
          entityId: member.id,
          payload: { customerId, tierId: current.overrideTierId },
        },
        tx,
      );
    });
    return this.summaryById(tenantId, member.id, now);
  }

  // ── Settings ───────────────────────────────────────────────────────────────

  async getSettings(tenantId: string): Promise<LoyaltySettings> {
    const [program, tiers] = await Promise.all([
      this.loyalty.getProgram(tenantId),
      this.loyalty.listTiers(tenantId),
    ]);
    const stored = await this.prisma.loyaltyProgram.findUnique({ where: { tenantId }, select: { updatedAt: true } });
    return {
      enabled: program.enabled,
      pointsPerSpendUnit: program.pointsPerSpendUnit,
      spendUnit: money(program.spendUnit),
      pointValue: money(program.pointValue),
      expiryMonths: program.expiryMonths,
      minRedeemPoints: program.minRedeemPoints,
      maxRedeemPercent: program.maxRedeemPercent,
      earnRetail: program.earnRetail,
      earnOtc: program.earnOtc,
      earnPrescriptionOnly: program.earnPrescriptionOnly,
      earnControlled: program.earnControlled,
      creditEarnsWhenPaid: program.creditEarnsWhenPaid,
      smsCodeLength: program.smsCodeLength,
      smsCodeTtlSeconds: program.smsCodeTtlSeconds,
      smsCodeMaxAttempts: program.smsCodeMaxAttempts,
      smsProvider: program.smsProvider,
      updatedAt: iso(stored?.updatedAt),
      tiers: tiers.map((tier) => ({
        id: tier.id,
        rank: tier.rank,
        name: tier.name,
        qualifyingSpend: money(tier.qualifyingSpend),
        minVisits: tier.minVisits,
        earnMultiplier: new Prisma.Decimal(tier.earnMultiplier).toFixed(2),
        memberDiscountPercent: new Prisma.Decimal(tier.memberDiscountPercent).toFixed(2),
        freeDelivery: tier.freeDelivery,
        priority: tier.priority,
      })),
      consentText: LOYALTY_CONSENT_TEXT,
    };
  }

  /**
   * Saves Settings › Customer loyalty. Tiers are matched by rank; a tier can be added at the
   * top or removed from the top only while nobody holds it and no tier history names it.
   * New thresholds apply as members' sales post and at the nightly review.
   */
  async saveSettings(user: RequestUser, dto: LoyaltySettingsDto): Promise<LoyaltySettings> {
    const { tenantId } = user;
    validateTiers(dto.tiers);
    const before = await this.getSettings(tenantId);
    await this.prisma.$transaction(async (tx) => {
      await this.loyalty.ensureProgram(tx, tenantId, user.userId);
      await tx.loyaltyProgram.update({
        where: { tenantId },
        data: {
          enabled: dto.enabled,
          pointsPerSpendUnit: dto.pointsPerSpendUnit,
          spendUnit: new Prisma.Decimal(dto.spendUnit),
          pointValue: new Prisma.Decimal(dto.pointValue),
          expiryMonths: dto.expiryMonths,
          minRedeemPoints: dto.minRedeemPoints,
          maxRedeemPercent: dto.maxRedeemPercent,
          earnRetail: dto.earnRetail,
          earnOtc: dto.earnOtc,
          earnPrescriptionOnly: dto.earnPrescriptionOnly,
          earnControlled: dto.earnControlled,
          creditEarnsWhenPaid: dto.creditEarnsWhenPaid,
          smsCodeLength: dto.smsCodeLength,
          smsCodeTtlSeconds: dto.smsCodeTtlSeconds,
          smsCodeMaxAttempts: dto.smsCodeMaxAttempts,
          updatedBy: user.userId,
        },
      });
      const stored = await tx.loyaltyTier.findMany({ where: { tenantId }, orderBy: { rank: "asc" } });
      const removed = stored.filter((tier) => tier.rank >= dto.tiers.length);
      for (const tier of removed) {
        const [holding, history] = await Promise.all([
          tx.customerLoyalty.count({
            where: { tenantId, OR: [{ tierId: tier.id }, { overrideTierId: tier.id }] },
          }),
          tx.customerTierChange.count({
            where: { tenantId, OR: [{ fromTierId: tier.id }, { toTierId: tier.id }] },
          }),
        ]);
        if (holding + history > 0) {
          throw new ConflictException({
            code: "LOYALTY_TIER_IN_USE",
            message: `${tier.name} has members or tier history, so it can't be removed.`,
            tierId: tier.id,
          });
        }
      }
      if (removed.length > 0) {
        await tx.loyaltyTier.deleteMany({ where: { tenantId, id: { in: removed.map((tier) => tier.id) } } });
      }
      for (const [rank, tier] of dto.tiers.entries()) {
        const data = {
          name: tier.name.trim(),
          qualifyingSpend: new Prisma.Decimal(tier.qualifyingSpend),
          minVisits: tier.minVisits,
          earnMultiplier: new Prisma.Decimal(tier.earnMultiplier),
          memberDiscountPercent: new Prisma.Decimal(tier.memberDiscountPercent),
          freeDelivery: tier.freeDelivery,
          priority: tier.priority,
        };
        await tx.loyaltyTier.upsert({
          where: { tenantId_rank: { tenantId, rank } },
          create: { tenantId, rank, ...data },
          update: data,
        });
      }
    });
    const after = await this.getSettings(tenantId);
    await this.audit.log({
      tenantId,
      actorUserId: user.userId,
      eventName: "loyalty.settings.updated",
      entityName: "loyalty_program",
      entityId: tenantId,
      payload: { before, after } as unknown as Prisma.InputJsonValue,
    });
    return after;
  }

  // ── Report ─────────────────────────────────────────────────────────────────

  async report(tenantId: string, range: { from?: string; to?: string }, now = new Date()): Promise<LoyaltyReport> {
    const to = range.to ? parseDate(range.to, "to") : now;
    const from = range.from ? parseDate(range.from, "from") : new Date(to.getTime() - 30 * 86_400_000);
    if (from >= to) {
      throw new BadRequestException({ code: "LOYALTY_REPORT_RANGE", message: "The start must be before the end." });
    }
    if (to.getTime() - from.getTime() > 366 * 86_400_000) {
      throw new BadRequestException({ code: "LOYALTY_REPORT_RANGE", message: "Pick a period of a year or less." });
    }
    const inPeriod = { gte: from, lt: to };
    const [program, tiers, active, joined, left, byKind, outstanding, sales, activeMembers] = await Promise.all([
      this.loyalty.getProgram(tenantId),
      this.loyalty.listTiers(tenantId),
      this.prisma.customerLoyalty.count({ where: { tenantId, status: LoyaltyMemberStatus.active } }),
      this.prisma.customerLoyalty.count({ where: { tenantId, enrolledAt: inPeriod } }),
      this.prisma.customerLoyalty.count({ where: { tenantId, leftAt: inPeriod } }),
      this.prisma.loyaltyLedgerEntry.groupBy({
        by: ["kind"],
        where: { tenantId, occurredAt: inPeriod },
        _sum: { points: true },
      }),
      this.prisma.customerLoyalty.aggregate({
        where: { tenantId, status: LoyaltyMemberStatus.active, pointsBalance: { gt: 0 } },
        _sum: { pointsBalance: true },
      }),
      this.prisma.loyaltySale.aggregate({
        where: { tenantId, soldAt: inPeriod, voidedAt: null, earnedPoints: { gt: 0 } },
        _count: true,
        _sum: { eligibleAmount: true, refundedEligibleAmount: true },
      }),
      this.prisma.customerLoyalty.findMany({
        where: { tenantId, status: LoyaltyMemberStatus.active },
        select: { tierId: true, overrideTierId: true, overrideUntil: true },
      }),
    ]);
    const sum = (kind: LoyaltyLedgerKind) => byKind.find((row) => row.kind === kind)?._sum.points ?? 0;
    const tierCounts = countByTier(activeMembers, now);
    const outstandingPoints = outstanding._sum.pointsBalance ?? 0;
    return {
      from: from.toISOString(),
      to: to.toISOString(),
      members: { active, joined, left },
      byTier: tiers.map((tier) => ({ tier: tierRef(tier), members: tierCounts.get(tier.id) ?? 0 })),
      points: {
        earned: sum(LoyaltyLedgerKind.earn),
        redeemed: -sum(LoyaltyLedgerKind.redeem) - sum(LoyaltyLedgerKind.redeem_reversal),
        expired: -sum(LoyaltyLedgerKind.expire),
        reversed: -sum(LoyaltyLedgerKind.earn_reversal),
        adjusted: sum(LoyaltyLedgerKind.adjust),
      },
      outstanding: { points: outstandingPoints, value: money(pointsValue(outstandingPoints, program.pointValue)) },
      memberSales: {
        count: sales._count,
        eligibleSpend: money(
          new Prisma.Decimal(sales._sum.eligibleAmount ?? 0).sub(sales._sum.refundedEligibleAmount ?? 0),
        ),
      },
      ...(await this.reportDetail(tenantId, { from, to }, tiers, now)),
    };
  }

  /**
   * C1 #397 phase 6: the rest of Reports › Loyalty and the dashboard card. Points by month, tier
   * moves, members' share of sales and basket, branches, and (as of now) lapsing members and
   * points about to expire.
   */
  private async reportDetail(
    tenantId: string,
    period: { from: Date; to: Date },
    tiers: LoyaltyTier[],
    now: Date,
  ): Promise<
    Pick<LoyaltyReport, "byMonth" | "tierMovements" | "salesShare" | "basketByTier" | "byBranch" | "lapsing" | "expiringSoon">
  > {
    const inPeriod = { gte: period.from, lt: period.to };
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { timezone: true } });
    const zone = safeTimeZone(tenant?.timezone);
    const months = reportMonths(zone, period.to);
    const tierById = new Map(tiers.map((tier) => [tier.id, tier]));
    const ref = (id: string | null) => {
      const tier = id ? tierById.get(id) : undefined;
      return tier ? tierRef(tier) : null;
    };
    const lapsingCutoff = new Date(now.getTime() - LAPSING_DAYS * 86_400_000);
    const soldInPeriod = { tenantId, soldAt: inPeriod, status: { not: "voided" as const } };

    const [monthly, moves, upCount, downCount, allSales, memberSales, walkIns, memberBaskets, branchKinds, lapsing, expiring] =
      await Promise.all([
        Promise.all(
          months.map((m) =>
            this.prisma.loyaltyLedgerEntry.groupBy({
              by: ["kind"],
              where: { tenantId, occurredAt: { gte: m.start, lt: m.end } },
              _sum: { points: true },
            }),
          ),
        ),
        this.prisma.customerTierChange.findMany({
          where: { tenantId, createdAt: inPeriod, reason: { notIn: [LoyaltyTierChangeReason.enrolled, LoyaltyTierChangeReason.left] } },
          orderBy: { createdAt: "desc" },
          take: REPORT_TIER_MOVES,
          select: {
            fromTierId: true,
            toTierId: true,
            reason: true,
            note: true,
            createdAt: true,
            member: { select: { customer: { select: { id: true, fullName: true } } } },
          },
        }),
        this.prisma.customerTierChange.count({
          where: { tenantId, createdAt: inPeriod, reason: { in: [LoyaltyTierChangeReason.upgrade] } },
        }),
        this.prisma.customerTierChange.count({
          where: { tenantId, createdAt: inPeriod, reason: { in: [...DOWNWARD] } },
        }),
        this.prisma.sale.aggregate({ where: soldInPeriod, _sum: { grandTotal: true } }),
        this.prisma.sale.aggregate({ where: { ...soldInPeriod, loyaltySale: { isNot: null } }, _sum: { grandTotal: true } }),
        this.prisma.sale.aggregate({
          where: { ...soldInPeriod, loyaltySale: { is: null } },
          _count: true,
          _sum: { grandTotal: true },
        }),
        this.prisma.$queryRaw<Array<{ tierId: string | null; sales: number; total: string }>>`
          SELECT CASE
                   WHEN cl.override_tier_id IS NOT NULL AND (cl.override_until IS NULL OR cl.override_until > ${now})
                   THEN cl.override_tier_id ELSE cl.tier_id
                 END::text AS "tierId",
                 count(*)::int AS sales,
                 coalesce(sum(s.grand_total), 0)::text AS total
            FROM sale s
            JOIN loyalty_sale ls ON ls.sale_id = s.id AND ls.tenant_id = s.tenant_id
            JOIN customer_loyalty cl ON cl.id = ls.member_id AND cl.tenant_id = ls.tenant_id
           WHERE s.tenant_id = ${tenantId}::uuid
             AND s.sold_at >= ${period.from} AND s.sold_at < ${period.to}
             AND s.status <> 'voided'
           GROUP BY 1`,
        this.prisma.loyaltyLedgerEntry.groupBy({
          by: ["branchId", "kind"],
          where: { tenantId, occurredAt: inPeriod, kind: { in: [LoyaltyLedgerKind.earn, LoyaltyLedgerKind.redeem, LoyaltyLedgerKind.redeem_reversal] } },
          _sum: { points: true },
        }),
        this.prisma.$queryRaw<Array<{ branchId: string | null; members: number }>>`
          SELECT coalesce(last.branch_id, cl.enrolled_branch_id)::text AS "branchId", count(*)::int AS members
            FROM customer_loyalty cl
            LEFT JOIN LATERAL (
              SELECT ls.branch_id, ls.sold_at
                FROM loyalty_sale ls
               WHERE ls.tenant_id = cl.tenant_id AND ls.member_id = cl.id AND ls.voided_at IS NULL
               ORDER BY ls.sold_at DESC
               LIMIT 1
            ) last ON true
           WHERE cl.tenant_id = ${tenantId}::uuid
             AND cl.status = 'active'
             AND cl.enrolled_at < ${lapsingCutoff}
             AND (last.sold_at IS NULL OR last.sold_at < ${lapsingCutoff})
           GROUP BY 1`,
        this.prisma.loyaltyLedgerEntry.groupBy({
          by: ["memberId"],
          where: {
            tenantId,
            remainingPoints: { gt: 0 },
            expiresAt: { gt: now, lte: new Date(now.getTime() + EXPIRING_SOON_DAYS * 86_400_000) },
            member: { status: LoyaltyMemberStatus.active },
          },
          _sum: { remainingPoints: true },
        }),
      ]);

    const branchIds = [
      ...new Set([...branchKinds.map((row) => row.branchId), ...lapsing.map((row) => row.branchId)].filter((id): id is string => !!id)),
    ];
    const branches = branchIds.length
      ? await this.prisma.branch.findMany({ where: { tenantId, id: { in: branchIds } }, select: { id: true, name: true } })
      : [];
    const branchRef = (id: string | null) => {
      const branch = id ? branches.find((b) => b.id === id) : undefined;
      return branch ? { id: branch.id, name: branch.name } : null;
    };

    const byBranch = new Map<string | null, { earned: number; used: number }>();
    for (const row of branchKinds) {
      const entry = byBranch.get(row.branchId) ?? { earned: 0, used: 0 };
      const points = row._sum.points ?? 0;
      if (row.kind === LoyaltyLedgerKind.earn) entry.earned += points;
      else entry.used -= points;
      byBranch.set(row.branchId, entry);
    }

    const average = (total: Prisma.Decimal.Value, count: number) =>
      count > 0 ? money(new Prisma.Decimal(total).div(count)) : "0.00";
    const baskets = memberBaskets
      .map((row) => ({ tier: ref(row.tierId), walkIn: false, sales: row.sales, average: average(row.total, row.sales) }))
      .sort((a, b) => (a.tier?.rank ?? -1) - (b.tier?.rank ?? -1));

    return {
      byMonth: months.map((m, i) => {
        const rows = monthly[i]!;
        const sum = (kind: LoyaltyLedgerKind) => rows.find((row) => row.kind === kind)?._sum.points ?? 0;
        return {
          month: m.key,
          earned: sum(LoyaltyLedgerKind.earn),
          used: -sum(LoyaltyLedgerKind.redeem) - sum(LoyaltyLedgerKind.redeem_reversal),
          expired: -sum(LoyaltyLedgerKind.expire),
        };
      }),
      tierMovements: {
        up: upCount,
        down: downCount,
        items: moves.map((move) => {
          const from = ref(move.fromTierId);
          const to = ref(move.toTierId);
          const down = DOWNWARD.has(move.reason) || (from !== null && to !== null && to.rank < from.rank);
          return {
            customerId: move.member.customer.id,
            customerName: move.member.customer.fullName,
            from,
            to,
            direction: down ? ("down" as const) : ("up" as const),
            reason: move.reason as LoyaltyTierChangeReasonName,
            note: move.note,
            occurredAt: move.createdAt.toISOString(),
          };
        }),
      },
      salesShare: {
        allSales: money(allSales._sum.grandTotal ?? 0),
        memberSales: money(memberSales._sum.grandTotal ?? 0),
      },
      basketByTier: [
        {
          tier: null,
          walkIn: true,
          sales: walkIns._count,
          average: average(walkIns._sum.grandTotal ?? 0, walkIns._count),
        },
        ...baskets,
      ],
      byBranch: [...byBranch.entries()]
        .map(([id, points]) => ({ branch: branchRef(id), ...points }))
        .sort((a, b) => b.earned - a.earned),
      lapsing: {
        days: LAPSING_DAYS,
        total: lapsing.reduce((sum, row) => sum + row.members, 0),
        byBranch: lapsing
          .map((row) => ({ branch: branchRef(row.branchId), members: row.members }))
          .sort((a, b) => b.members - a.members),
      },
      expiringSoon: {
        days: EXPIRING_SOON_DAYS,
        members: expiring.length,
        points: expiring.reduce((sum, row) => sum + (row._sum.remainingPoints ?? 0), 0),
      },
    };
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  private async summaryById(tenantId: string, memberId: string, now: Date) {
    const member = await this.prisma.customerLoyalty.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: memberId } },
    });
    return this.summary(tenantId, member, now);
  }

  private async customer(tenantId: string, customerId: string) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, tenantId },
      select: { id: true, phone: true, isActive: true },
    });
    if (!customer) throw new NotFoundException("Customer not found");
    return customer;
  }

  private async requireMember(tenantId: string, customerId: string) {
    await this.customer(tenantId, customerId);
    const member = await this.prisma.customerLoyalty.findFirst({ where: { tenantId, customerId } });
    if (!member) {
      throw new NotFoundException({ code: "LOYALTY_NOT_MEMBER", message: "This customer is not a member." });
    }
    return member;
  }

  private requireOwner(user: RequestUser) {
    if (!user.branchRoles.some((entry) => entry.role === RoleName.owner)) {
      throw new ForbiddenException({
        code: "LOYALTY_OWNER_ONLY",
        message: "Only the owner can set a member's tier by hand.",
      });
    }
  }
}

/** Ranks run from 0 in order; the entry tier needs nothing; each tier above needs more spend. */
export function validateTiers(tiers: LoyaltySettingsDto["tiers"]) {
  const fail = (message: string) => {
    throw new BadRequestException({ code: "LOYALTY_TIERS_INVALID", message });
  };
  if (tiers.length < 1 || tiers.length > 6) fail("Keep between one and six tiers.");
  const names = new Set<string>();
  tiers.forEach((tier, rank) => {
    const name = tier.name.trim();
    if (!name) fail("Every tier needs a name.");
    if (names.has(name.toLowerCase())) fail(`Two tiers are called ${name}.`);
    names.add(name.toLowerCase());
    if (rank === 0 && (toCents(tier.qualifyingSpend) !== 0 || tier.minVisits !== 0)) {
      fail(`${name} is the tier every member starts in, so it needs no spend or visits.`);
    }
    if (rank > 0) {
      const below = tiers[rank - 1]!;
      if (toCents(tier.qualifyingSpend) <= toCents(below.qualifyingSpend)) {
        fail(`${name} needs more spend than ${below.name.trim()}.`);
      }
      if (tier.minVisits < below.minVisits) fail(`${name} can't need fewer visits than ${below.name.trim()}.`);
    }
  });
}

/** How many of these members have each tier in force: the owner's hand-set tier while it lasts. */
function countByTier(
  members: Array<Pick<CustomerLoyalty, "tierId" | "overrideTierId" | "overrideUntil">>,
  now: Date,
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const member of members) {
    const tierId = overrideActive(member, now) ? member.overrideTierId : member.tierId;
    if (tierId) counts.set(tierId, (counts.get(tierId) ?? 0) + 1);
  }
  return counts;
}

function parseDate(value: string, field: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new BadRequestException({ code: "LOYALTY_REPORT_RANGE", message: `${field} is not a date.` });
  }
  return date;
}

/** The report's calendar months in the pharmacy's time zone: the six ending with the month `to`
 *  falls in (the last instant of the period), oldest first, each with where it starts and ends. */
export function reportMonths(zone: string, to: Date, count = REPORT_MONTHS) {
  const last = businessDateKey(zone, new Date(to.getTime() - 1));
  let year = Number(last.slice(0, 4));
  let month = Number(last.slice(5, 7));
  const keys: string[] = [];
  for (let i = 0; i < count; i++) {
    keys.unshift(`${year}-${String(month).padStart(2, "0")}`);
    month -= 1;
    if (month === 0) {
      month = 12;
      year -= 1;
    }
  }
  const startOf = (key: string) => startOfBusinessDay(zone, `${key}-01`);
  const after = (key: string) => {
    const y = Number(key.slice(0, 4));
    const m = Number(key.slice(5, 7));
    return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  };
  return keys.map((key) => ({ key, start: startOf(key), end: startOf(after(key)) }));
}

/**
 * A correction must carry a key so a retry posts once: the body's `requestId` or the
 * `Idempotency-Key` header. Both may be sent, but then they must match.
 */
function adjustRequestKey(requestId: string | undefined, header: string | undefined): string {
  const fromHeader = header?.trim() || undefined;
  if (fromHeader && fromHeader.length > ADJUST_REQUEST_KEY_MAX) {
    throw new BadRequestException({
      code: "LOYALTY_REQUEST_ID_INVALID",
      message: `The Idempotency-Key header can be at most ${ADJUST_REQUEST_KEY_MAX} characters.`,
    });
  }
  if (requestId && fromHeader && requestId !== fromHeader) {
    throw new BadRequestException({
      code: "LOYALTY_REQUEST_ID_INVALID",
      message: "The requestId and the Idempotency-Key header don't match.",
    });
  }
  const key = requestId ?? fromHeader;
  if (!key) {
    throw new BadRequestException({
      code: "LOYALTY_REQUEST_ID_REQUIRED",
      message: "Send a requestId or an Idempotency-Key header so a retry can't add the points twice.",
    });
  }
  return key;
}
