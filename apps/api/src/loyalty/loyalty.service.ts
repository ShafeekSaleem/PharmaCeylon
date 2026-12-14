import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import {
  LoyaltyLedgerKind,
  LoyaltyMemberStatus,
  Prisma,
  type LoyaltyLedgerEntry,
  type LoyaltyProgram,
  type LoyaltyTier,
} from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { DEFAULT_LOYALTY_TIERS, allocateFromLots, expiryFor } from "./loyalty-math";

type Tx = Prisma.TransactionClient;

/** Kinds that only ever add points, and kinds that only ever take them. `adjust` may do either. */
const ADDING_KINDS: ReadonlySet<LoyaltyLedgerKind> = new Set([
  LoyaltyLedgerKind.earn,
  LoyaltyLedgerKind.redeem_reversal,
]);
const TAKING_KINDS: ReadonlySet<LoyaltyLedgerKind> = new Set([
  LoyaltyLedgerKind.redeem,
  LoyaltyLedgerKind.earn_reversal,
  LoyaltyLedgerKind.expire,
]);

export type LoyaltyPostInput = {
  tenantId: string;
  memberId: string;
  kind: LoyaltyLedgerKind;
  /** Signed: positive adds to the balance, negative takes from it. Never zero. */
  points: number;
  /** Makes the post idempotent, e.g. `earn:sale:<id>`. A retry returns the first row. */
  dedupeKey: string;
  /** When it happened: the sale time for an offline sale replayed later. */
  occurredAt: Date;
  /** Required on a positive row: when what is left of it expires. */
  expiresAt?: Date | null;
  saleId?: string | null;
  sourceId?: string | null;
  branchId?: string | null;
  actorUserId?: string | null;
  reason?: string | null;
  /**
   * A negative row takes from the member's open lots oldest expiry first. Name lots here to take
   * only from them, as expiry does for the one lot that reached its date.
   */
  fromLotIds?: readonly string[];
};

export type LoyaltyPostResult = {
  entry: LoyaltyLedgerEntry;
  /** True when the dedupe key had already been posted: nothing changed. */
  replayed: boolean;
  /** The member's balance after the post (unchanged on a replay). */
  balance: number;
};

export type LockedMember = { id: string; status: LoyaltyMemberStatus; points_balance: number };

/**
 * C1 #397: the only writer of loyalty balances and the points ledger.
 *
 * Every change is a ledger row written in the caller's transaction, after the member row is
 * locked (`SELECT … FOR UPDATE`), so two counters spending the same balance at once queue behind
 * each other instead of both succeeding. The member row's `points_balance` is a cache of the
 * ledger, moved by the same statement order every time; `scripts/reconcile-loyalty.mjs` checks
 * it, and `scripts/check-loyalty-writes.mjs` fails the lint step if anything else writes these
 * tables.
 *
 * Positive rows are lots with an expiry date. Negative rows take points from lots, oldest expiry
 * first, and record which lots in `loyalty_point_allocation`, so a refund can give spent points
 * back with their own expiry. A take-back may leave the balance below zero (the points were
 * already spent); the next points earned pay that off before they can be spent.
 */
@Injectable()
export class LoyaltyService {
  constructor(private readonly prisma: PrismaService) {}

  /** The pharmacy's programme, or the starting values if nobody has opened the settings yet. */
  async getProgram(tenantId: string, client: Tx | PrismaService = this.prisma) {
    const stored = await client.loyaltyProgram.findUnique({ where: { tenantId } });
    return stored ?? defaultProgram(tenantId);
  }

  /** Tiers in rank order; the starting tiers when none are stored. */
  async listTiers(tenantId: string, client: Tx | PrismaService = this.prisma) {
    const tiers = await client.loyaltyTier.findMany({ where: { tenantId }, orderBy: { rank: "asc" } });
    return tiers.length > 0 ? tiers : DEFAULT_LOYALTY_TIERS.map((tier) => defaultTier(tenantId, tier));
  }

  /**
   * Stores the programme and the starting tiers the first time the settings are saved or a
   * customer is enrolled, so later changes have rows to change. Off until someone turns it on.
   */
  async ensureProgram(tx: Tx, tenantId: string, actorUserId: string | null): Promise<LoyaltyProgram> {
    const existing = await tx.loyaltyProgram.findUnique({ where: { tenantId } });
    if (existing) return existing;
    const program = await tx.loyaltyProgram.upsert({
      where: { tenantId },
      create: { tenantId, updatedBy: actorUserId },
      update: {},
    });
    await tx.loyaltyTier.createMany({
      data: DEFAULT_LOYALTY_TIERS.map((tier) => ({ tenantId, ...tier })),
      skipDuplicates: true,
    });
    return program;
  }

  /**
   * OB1 C3: points a customer held in the pharmacy's old system wait on their opening balance
   * until they are an active member (joining asks their consent), then post once, as an `adjust`
   * that expires like earned points. Called when they join and when an import brings points for
   * someone already a member. Returns the points posted, 0 when there was nothing to post.
   */
  async postOpeningPoints(
    tx: Tx,
    input: { tenantId: string; customerId: string; actorUserId: string; branchId?: string | null; now: Date },
  ): Promise<number> {
    const { tenantId, customerId, now } = input;
    const member = await tx.customerLoyalty.findFirst({
      where: { tenantId, customerId, status: LoyaltyMemberStatus.active },
      select: { id: true },
    });
    if (!member) return 0;
    const opening = await tx.customerOpeningBalance.findFirst({
      where: { tenantId, customerId, points: { gt: 0 }, pointsPostedAt: null },
      select: { id: true, points: true },
    });
    if (!opening) return 0;
    // Claim it first, so two posts at once can't both add the points.
    const claimed = await tx.customerOpeningBalance.updateMany({
      where: { id: opening.id, tenantId, pointsPostedAt: null },
      data: { pointsPostedAt: now },
    });
    if (claimed.count !== 1) return 0;
    const program = await this.getProgram(tenantId, tx);
    await this.post(tx, {
      tenantId,
      memberId: member.id,
      kind: LoyaltyLedgerKind.adjust,
      points: opening.points,
      dedupeKey: `opening:${opening.id}`,
      occurredAt: now,
      expiresAt: expiryFor(now, program.expiryMonths),
      sourceId: opening.id,
      branchId: input.branchId ?? null,
      actorUserId: input.actorUserId,
      reason: "Opening points carried over from the previous system",
    });
    return opening.points;
  }

  /** Posts one ledger row. Call inside the transaction that does the thing it records. */
  async post(tx: Tx, input: LoyaltyPostInput): Promise<LoyaltyPostResult> {
    validatePostShape(input);

    const replay = await this.findByDedupeKey(tx, input.tenantId, input.dedupeKey);
    if (replay) return { entry: replay, replayed: true, balance: await this.balanceOf(tx, input) };

    const member = await this.lockMember(tx, input.tenantId, input.memberId);
    // Another transaction may have posted the same key while this one waited for the lock.
    const raced = await this.findByDedupeKey(tx, input.tenantId, input.dedupeKey);
    if (raced) return { entry: raced, replayed: true, balance: member.points_balance };

    if (member.status === LoyaltyMemberStatus.left && (input.kind === "earn" || input.kind === "redeem")) {
      throw new ConflictException({
        code: "LOYALTY_MEMBER_LEFT",
        message: "This customer has left the rewards programme.",
      });
    }

    const balanceBefore = member.points_balance;
    const balanceAfter = balanceBefore + input.points;
    if (input.kind === LoyaltyLedgerKind.redeem && balanceAfter < 0) {
      throw new ConflictException({
        code: "LOYALTY_INSUFFICIENT_POINTS",
        message: `Only ${Math.max(0, balanceBefore)} points are available.`,
        available: Math.max(0, balanceBefore),
      });
    }

    const entry =
      input.points > 0
        ? await this.postLot(tx, input, balanceBefore)
        : await this.postDebit(tx, input);

    await tx.customerLoyalty.update({
      where: { tenantId_id: { tenantId: input.tenantId, id: input.memberId } },
      data: { pointsBalance: { increment: input.points }, balanceUpdatedAt: new Date() },
    });
    return { entry, replayed: false, balance: balanceAfter };
  }

  /**
   * Expires what is left of every lot whose date has passed, one member per transaction. Safe to
   * run twice: each lot expires once (`expire:lot:<id>`) and an expired lot has nothing left.
   */
  async expireDue(tenantId: string, asOf: Date = new Date()): Promise<{ members: number; points: number }> {
    const due = await this.prisma.loyaltyLedgerEntry.findMany({
      where: { tenantId, remainingPoints: { gt: 0 }, expiresAt: { lte: asOf } },
      select: { memberId: true },
      distinct: ["memberId"],
    });
    let points = 0;
    for (const { memberId } of due) {
      points += await this.prisma.$transaction(async (tx) => {
        await this.lockMember(tx, tenantId, memberId);
        const lots = await tx.loyaltyLedgerEntry.findMany({
          where: { tenantId, memberId, remainingPoints: { gt: 0 }, expiresAt: { lte: asOf } },
          orderBy: [{ expiresAt: "asc" }, { createdAt: "asc" }, { id: "asc" }],
        });
        let expired = 0;
        for (const lot of lots) {
          const left = lot.remainingPoints ?? 0;
          if (left <= 0) continue;
          const result = await this.post(tx, {
            tenantId,
            memberId,
            kind: LoyaltyLedgerKind.expire,
            points: -left,
            dedupeKey: `expire:lot:${lot.id}`,
            occurredAt: lot.expiresAt ?? asOf,
            branchId: null,
            fromLotIds: [lot.id],
          });
          if (!result.replayed) expired += left;
        }
        return expired;
      });
    }
    return { members: due.length, points };
  }

  private async postLot(tx: Tx, input: LoyaltyPostInput, balanceBefore: number) {
    // Points owed from earlier take-backs are paid first out of new points.
    const debt = balanceBefore < 0 ? Math.min(input.points, -balanceBefore) : 0;
    const entry = await tx.loyaltyLedgerEntry.create({
      data: {
        ...rowData(input),
        remainingPoints: input.points - debt,
        expiresAt: input.expiresAt!,
      },
    });
    if (debt > 0) {
      const debits = await this.outstandingDebits(tx, input.tenantId, input.memberId);
      let left = debt;
      const allocations: Prisma.LoyaltyPointAllocationCreateManyInput[] = [];
      for (const debit of debits) {
        if (left === 0) break;
        const take = Math.min(debit.outstanding, left);
        allocations.push({
          tenantId: input.tenantId,
          memberId: input.memberId,
          debitEntryId: debit.id,
          lotEntryId: entry.id,
          points: take,
        });
        left -= take;
      }
      if (allocations.length > 0) await tx.loyaltyPointAllocation.createMany({ data: allocations });
    }
    return entry;
  }

  private async postDebit(tx: Tx, input: LoyaltyPostInput) {
    const lots = await tx.loyaltyLedgerEntry.findMany({
      where: {
        tenantId: input.tenantId,
        memberId: input.memberId,
        remainingPoints: { gt: 0 },
        ...(input.fromLotIds ? { id: { in: [...input.fromLotIds] } } : {}),
      },
      orderBy: [{ expiresAt: "asc" }, { createdAt: "asc" }, { id: "asc" }],
      select: { id: true, remainingPoints: true },
    });
    const { allocations, shortfall } = allocateFromLots(
      lots.map((lot) => ({ id: lot.id, remainingPoints: lot.remainingPoints ?? 0 })),
      -input.points,
    );
    if (shortfall > 0 && input.fromLotIds) {
      throw new ConflictException({
        code: "LOYALTY_LOT_CHANGED",
        message: "Those points have already been used.",
      });
    }
    const entry = await tx.loyaltyLedgerEntry.create({
      data: { ...rowData(input), remainingPoints: null, expiresAt: null },
    });
    for (const allocation of allocations) {
      await tx.loyaltyLedgerEntry.update({
        where: { tenantId_id: { tenantId: input.tenantId, id: allocation.lotId } },
        data: { remainingPoints: { decrement: allocation.points } },
      });
    }
    if (allocations.length > 0) {
      await tx.loyaltyPointAllocation.createMany({
        data: allocations.map((allocation) => ({
          tenantId: input.tenantId,
          memberId: input.memberId,
          debitEntryId: entry.id,
          lotEntryId: allocation.lotId,
          points: allocation.points,
        })),
      });
    }
    return entry;
  }

  /**
   * Locks the member row for the rest of the caller's transaction. Every balance or tier change
   * takes this lock first, so changes to one member queue instead of racing.
   */
  async lockMember(tx: Tx, tenantId: string, memberId: string): Promise<LockedMember> {
    const rows = await tx.$queryRaw<LockedMember[]>`
      SELECT "id", "status", "points_balance"
        FROM "customer_loyalty"
       WHERE "tenant_id" = ${tenantId}::uuid AND "id" = ${memberId}::uuid
       FOR UPDATE`;
    const member = rows[0];
    if (!member) throw new NotFoundException("Loyalty member not found");
    return member;
  }

  /** Negative rows whose points were not all taken from lots, oldest first. */
  private async outstandingDebits(tx: Tx, tenantId: string, memberId: string) {
    const rows = await tx.$queryRaw<{ id: string; outstanding: number }[]>`
      SELECT e."id", (-e."points" - COALESCE(SUM(a."points"), 0))::int AS "outstanding"
        FROM "loyalty_ledger_entry" e
        LEFT JOIN "loyalty_point_allocation" a
          ON a."tenant_id" = e."tenant_id" AND a."debit_entry_id" = e."id"
       WHERE e."tenant_id" = ${tenantId}::uuid
         AND e."member_id" = ${memberId}::uuid
         AND e."points" < 0
       GROUP BY e."id", e."points", e."occurred_at", e."created_at"
      HAVING -e."points" - COALESCE(SUM(a."points"), 0) > 0
       ORDER BY e."occurred_at", e."created_at", e."id"`;
    return rows;
  }

  private findByDedupeKey(tx: Tx, tenantId: string, dedupeKey: string) {
    return tx.loyaltyLedgerEntry.findUnique({
      where: { tenantId_dedupeKey: { tenantId, dedupeKey } },
    });
  }

  private async balanceOf(tx: Tx, input: { tenantId: string; memberId: string }) {
    const member = await tx.customerLoyalty.findUnique({
      where: { tenantId_id: { tenantId: input.tenantId, id: input.memberId } },
      select: { pointsBalance: true },
    });
    return member?.pointsBalance ?? 0;
  }
}

function rowData(input: LoyaltyPostInput) {
  return {
    tenantId: input.tenantId,
    memberId: input.memberId,
    kind: input.kind,
    points: input.points,
    saleId: input.saleId ?? null,
    sourceId: input.sourceId ?? null,
    branchId: input.branchId ?? null,
    actorUserId: input.actorUserId ?? null,
    reason: input.reason ?? null,
    dedupeKey: input.dedupeKey,
    occurredAt: input.occurredAt,
  };
}

function validatePostShape(input: LoyaltyPostInput) {
  if (!Number.isInteger(input.points) || input.points === 0) {
    throw new BadRequestException("Points must be a whole number other than zero.");
  }
  if (ADDING_KINDS.has(input.kind) && input.points < 0) {
    throw new BadRequestException(`A ${input.kind} row adds points.`);
  }
  if (TAKING_KINDS.has(input.kind) && input.points > 0) {
    throw new BadRequestException(`A ${input.kind} row takes points.`);
  }
  if (input.points > 0 && !input.expiresAt) {
    throw new BadRequestException("Points added need an expiry date.");
  }
  if (input.points > 0 && input.fromLotIds) {
    throw new BadRequestException("Only a row that takes points can name lots.");
  }
  if (input.kind === LoyaltyLedgerKind.adjust && !input.reason?.trim()) {
    throw new BadRequestException("An adjustment needs a reason.");
  }
  if (!input.dedupeKey.trim() || input.dedupeKey.length > 160) {
    throw new BadRequestException("A ledger row needs a dedupe key of at most 160 characters.");
  }
}

function defaultProgram(tenantId: string): LoyaltyProgram {
  const now = new Date(0);
  return {
    id: "",
    tenantId,
    enabled: false,
    pointsPerSpendUnit: 1,
    spendUnit: new Prisma.Decimal(100),
    pointValue: new Prisma.Decimal(1),
    expiryMonths: 12,
    minRedeemPoints: 100,
    maxRedeemPercent: 50,
    earnRetail: true,
    earnOtc: true,
    earnPrescriptionOnly: false,
    earnControlled: false,
    creditEarnsWhenPaid: true,
    smsCodeLength: 6,
    smsCodeTtlSeconds: 300,
    smsCodeMaxAttempts: 3,
    smsProvider: null,
    updatedBy: null,
    createdAt: now,
    updatedAt: now,
  };
}

function defaultTier(tenantId: string, tier: (typeof DEFAULT_LOYALTY_TIERS)[number]): LoyaltyTier {
  const now = new Date(0);
  return {
    id: "",
    tenantId,
    rank: tier.rank,
    name: tier.name,
    qualifyingSpend: new Prisma.Decimal(tier.qualifyingSpend),
    minVisits: tier.minVisits,
    earnMultiplier: new Prisma.Decimal(tier.earnMultiplier),
    memberDiscountPercent: new Prisma.Decimal(tier.memberDiscountPercent),
    freeDelivery: tier.freeDelivery,
    priority: tier.priority,
    createdAt: now,
    updatedAt: now,
  };
}
