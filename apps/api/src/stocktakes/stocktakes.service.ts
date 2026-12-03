import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  Prisma,
  StockMovementType,
  StocktakeCondition,
  StocktakeCountStatus,
  StocktakeScope,
  StocktakeStatus,
  StocktakeVarianceReason,
} from "@prisma/client";
import { randomUUID } from "crypto";
import { nextDocumentNumber } from "../common/document-sequence.util";
import { AuditService } from "../audit/audit.service";
import { PrismaService } from "../prisma/prisma.service";
import { StockService, type QuarantineLine } from "../inventory/stock/stock.service";
import { AccessService, type ActorAccess } from "../security/access.service";
import { ManagementApprovalsService } from "../security/management-approvals.service";
import { stocktakeApprovalMaterial } from "../security/stocktake-approval-material";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import type { CommandProvenance } from "../terminals/command-provenance";
import { denied } from "../terminals/terminal-wire";
import { POS_ROLLOUT_SELECT, resolvePosRollout } from "../tenant/pos-rollout";
import { ApproveStocktakeDto } from "./dto/approve-stocktake.dto";
import { CreateStocktakeDto } from "./dto/create-stocktake.dto";
import { UpsertStocktakeLinesDto } from "./dto/upsert-stocktake-lines.dto";
import {
  AddStocktakeLinesDto,
  RemoveStocktakeLinesDto,
  RequestRecountDto,
  ReviewStocktakeLinesDto,
  UpdateStocktakeDto,
} from "./dto/update-stocktake.dto";

/** Ledger rows that never change on hand: quarantine pairs, and the old reservation entries. */
const NON_PHYSICAL_MOVEMENTS: StockMovementType[] = [
  StockMovementType.stocktake_in,
  StockMovementType.stocktake_out,
  StockMovementType.quarantine_hold,
  StockMovementType.quarantine_release,
  StockMovementType.transfer_reserve_out,
  StockMovementType.transfer_reserve_release,
];
/** Counted as one of these, the units are on the shelf but must not be sold. */
const UNFIT_CONDITIONS = new Set<StocktakeCondition>([
  StocktakeCondition.damaged,
  StocktakeCondition.expired,
  StocktakeCondition.temperature_affected,
]);

const CONDITION_LABELS: Record<StocktakeCondition, string> = {
  saleable: "saleable",
  damaged: "damaged",
  expired: "expired",
  quarantined: "quarantined",
  opened_pack: "an opened pack",
  missing_label: "missing a label",
  temperature_affected: "temperature-affected",
};

const VARIANCE_REASON_LABELS: Record<StocktakeVarianceReason, string> = {
  unrecorded_sale: "Unrecorded sale",
  unrecorded_receipt: "Unrecorded receipt",
  damaged_stock: "Damaged stock",
  expired_stock: "Expired stock",
  supplier_shortage: "Supplier shortage",
  wrong_batch_used: "Wrong batch used",
  unit_conversion_error: "Unit conversion error",
  transfer_not_recorded: "Transfer not recorded",
  return_not_recorded: "Return not recorded",
  counting_error: "Counting error",
  suspected_theft_loss: "Suspected theft or loss",
  other: "Other",
};

const BLIND_RESTRICTED_STATUSES: StocktakeStatus[] = [
  StocktakeStatus.draft,
  StocktakeStatus.scheduled,
  StocktakeStatus.counting,
  StocktakeStatus.submitted,
  StocktakeStatus.under_review,
  StocktakeStatus.approved,
];
const HEADER_EDITABLE_STATUSES: StocktakeStatus[] = [
  StocktakeStatus.draft,
  StocktakeStatus.scheduled,
  StocktakeStatus.counting,
  StocktakeStatus.submitted,
];
const PRE_REVIEW_STATUSES: StocktakeStatus[] = [
  StocktakeStatus.draft,
  StocktakeStatus.scheduled,
  StocktakeStatus.counting,
];
const STARTABLE_STATUSES: StocktakeStatus[] = [
  StocktakeStatus.draft,
  StocktakeStatus.scheduled,
];
const REVIEWABLE_LINE_STATUSES: StocktakeStatus[] = [
  StocktakeStatus.under_review,
  StocktakeStatus.approved,
];
const CANCELLABLE_STATUSES: StocktakeStatus[] = [
  StocktakeStatus.draft,
  StocktakeStatus.scheduled,
  StocktakeStatus.counting,
  StocktakeStatus.submitted,
  StocktakeStatus.under_review,
];

const STOCKTAKE_INCLUDE = {
  counter: { select: { id: true, fullName: true } },
  reviewer: { select: { id: true, fullName: true } },
  approver: { select: { id: true, fullName: true } },
  poster: { select: { id: true, fullName: true } },
  completer: { select: { id: true, fullName: true } },
  assignments: {
    include: {
      user: { select: { id: true, fullName: true } },
    },
    orderBy: { createdAt: "asc" as const },
  },
  snapshotLines: true,
  countEntries: true,
  postings: {
    include: { lines: true },
    orderBy: { postedAt: "asc" as const },
  },
  lines: {
    include: {
      product: { select: { id: true, sku: true, name: true } },
      batch: {
        select: {
          id: true,
          batchNo: true,
          expiryDate: true,
          isQuarantined: true,
          costPrice: true,
        },
      },
      countEntries: {
        include: { counter: { select: { id: true, fullName: true } } },
        orderBy: { countedAt: "asc" as const },
      },
    },
  },
} as const;

type StocktakeRow = Prisma.StocktakeGetPayload<{
  include: typeof STOCKTAKE_INCLUDE;
}>;

type RoleFlags = {
  canWrite: boolean;
  canReview: boolean;
  canApprove: boolean;
  canPost: boolean;
  canViewExpected: boolean;
  /** Counting stock says nothing about being allowed to know what it cost. */
  canViewCost: boolean;
  /** Who is asking, and whether their role may approve a count they took part in. */
  userId: string;
  canSelfApprove: boolean;
};

type MovementRef = {
  id: string;
  movementType: StockMovementType;
  referenceType: string;
  referenceId: string;
  qtyDelta: number;
  reason: string | null;
  occurredAt: string;
};

type MovementSummary = {
  delta: number;
  refs: MovementRef[];
};

/**
 * Split a batch's movements since the snapshot at the moment the line was counted. Movements up
 * to the count are already reflected on the shelf the counter saw, so they belong in what the
 * counter should have found; movements after it (sales while the count waited for review) are
 * real and must survive posting. The variance is therefore counted − (snapshot + before count),
 * and posting that difference leaves later movements in place.
 */
function movementsAtCount(summary: MovementSummary | undefined, countedAt: Date | null) {
  let beforeCount = 0;
  let afterCount = 0;
  for (const ref of summary?.refs ?? []) {
    if (countedAt && new Date(ref.occurredAt) > countedAt) afterCount += ref.qtyDelta;
    else beforeCount += ref.qtyDelta;
  }
  return { beforeCount, afterCount };
}

/** What the counter should have found: snapshot plus movements up to the count. */
function expectedAtCount(
  snapshotQty: number,
  summary: MovementSummary | undefined,
  countedAt: Date | null,
) {
  return snapshotQty + movementsAtCount(summary, countedAt).beforeCount;
}

/** On hand per batch from the running totals — what a counter should find on the shelf. */
async function onHandByBatch(
  tx: Prisma.TransactionClient,
  tenantId: string,
  batchIds: string[],
): Promise<Map<string, number>> {
  if (batchIds.length === 0) return new Map();
  const rows = await tx.batchStock.findMany({
    where: { tenantId, batchId: { in: batchIds } },
    select: { batchId: true, onHandQty: true },
  });
  return new Map(rows.map((row) => [row.batchId, row.onHandQty]));
}

function utcToday(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function toIso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

function roleFlags(access: ActorAccess): RoleFlags {
  const canWrite = access.has("stocktakes.use");
  const canReview = access.has("stocktakes.review");
  return {
    canWrite,
    canReview,
    canApprove: canReview,
    canPost: canReview,
    canViewExpected: canReview,
    canViewCost: access.has("costs.view"),
    userId: access.userId,
    canSelfApprove: access.canSelfApprove,
  };
}

@Injectable()
export class StocktakesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly stock: StockService,
    private readonly access: AccessService,
    private readonly approvals: ManagementApprovalsService,
  ) {}

  private assertReviewer(access: ActorAccess) {
    if (!access.has("stocktakes.review")) {
      throw new ForbiddenException("Your role can't review stocktakes");
    }
  }

  /** Everyone who counted: the stocktake's creator and each person who entered a count. */
  private countersOf(row: Pick<StocktakeRow, "countedBy" | "lines">): string[] {
    const counters = new Set<string>([row.countedBy]);
    for (const line of row.lines) {
      for (const entry of line.countEntries) counters.add(entry.counter.id);
    }
    return [...counters];
  }

  /**
   * The reviewer explains each variance and then approves the count, so one rule covers both:
   * someone who counted can't review their own count unless their role may approve its own
   * requests. Checked when review starts, not only at approval, so the person explaining a
   * variance is never the person who produced it.
   */
  private assertMayReview(access: ActorAccess, row: Pick<StocktakeRow, "countedBy" | "lines">) {
    this.assertReviewer(access);
    if (access.canSelfApprove) return;
    if (this.countersOf(row).includes(access.userId)) {
      throw new ForbiddenException(
        "You counted this stocktake, and your role can't approve its own requests, so someone else reviews it.",
      );
    }
  }

  private isBlindRestricted(stocktake: Pick<StocktakeRow, "blindCount" | "status">, flags: RoleFlags) {
    if (!stocktake.blindCount) return false;
    if (!BLIND_RESTRICTED_STATUSES.includes(stocktake.status)) return false;
    // Supervisors may see expected only after review starts — not while counting.
    if (flags.canViewExpected) {
      return (
        stocktake.status === StocktakeStatus.draft ||
        stocktake.status === StocktakeStatus.scheduled ||
        stocktake.status === StocktakeStatus.counting ||
        stocktake.status === StocktakeStatus.submitted
      );
    }
    return true;
  }

  private assertLineEditable(status: StocktakeStatus) {
    if (status !== StocktakeStatus.counting) {
      throw new BadRequestException("Counts can only be edited while the stocktake is counting");
    }
  }

  private assertHeaderEditable(status: StocktakeStatus) {
    if (!HEADER_EDITABLE_STATUSES.includes(status)) {
      throw new BadRequestException(`Stocktake cannot be updated in status ${status}`);
    }
  }

  private async resolveSeedBatches(
    tx: Prisma.TransactionClient,
    tenantId: string,
    branchId: string,
    dto: CreateStocktakeDto,
  ): Promise<Array<{ id: string; productId: string; systemQty: number }>> {
    const scope = dto.scope ?? StocktakeScope.full;
    const nearDays = dto.nearExpiryDays ?? 90;
    const today = utcToday();
    const nearCutoff = new Date(today);
    nearCutoff.setUTCDate(nearCutoff.getUTCDate() + nearDays);

    const where: Prisma.BatchWhereInput = { tenantId, branchId };
    if (dto.batchIds?.length) {
      where.id = { in: dto.batchIds };
    } else if (scope === StocktakeScope.quarantined) {
      where.stock = { is: { quarantinedQty: { gt: 0 } } };
    } else if (scope === StocktakeScope.near_expiry) {
      where.expiryDate = { lte: nearCutoff };
    }

    if (scope === StocktakeScope.custom && !dto.batchIds?.length) {
      throw new BadRequestException("Custom scope requires batchIds");
    }

    const batches = await tx.batch.findMany({
      where,
      select: { id: true, productId: true, expiryDate: true },
    });

    const qtyMap = await onHandByBatch(
      tx,
      tenantId,
      batches.map((b) => b.id),
    );

    let seed = batches.map((b) => ({
      id: b.id,
      productId: b.productId,
      systemQty: qtyMap.get(b.id) ?? 0,
      expiryDate: b.expiryDate,
    }));

    if (dto.batchIds?.length) {
      return seed.map(({ id, productId, systemQty }) => ({ id, productId, systemQty }));
    }

    if (scope === StocktakeScope.zero_stock) {
      seed = seed.filter((b) => b.systemQty === 0);
    } else if (scope === StocktakeScope.near_expiry) {
      seed = seed.filter((b) => b.systemQty !== 0 || b.expiryDate < today);
    } else if (scope !== StocktakeScope.quarantined) {
      seed = seed.filter((b) => b.systemQty !== 0);
    }

    return seed.map(({ id, productId, systemQty }) => ({ id, productId, systemQty }));
  }

  private async validateUsers(
    tx: Prisma.TransactionClient,
    tenantId: string,
    userIds: string[],
  ): Promise<string[]> {
    const unique = [...new Set(userIds)];
    if (unique.length === 0) return [];
    const users = await tx.appUser.findMany({
      where: {
        id: { in: unique },
        tenantMemberships: { some: { tenantId, isActive: true } },
      },
      select: { id: true },
    });
    if (users.length !== unique.length) {
      throw new BadRequestException("One or more assigned users are invalid");
    }
    return unique;
  }

  private async syncAssignments(
    tx: Prisma.TransactionClient,
    tenantId: string,
    stocktakeId: string,
    counterIds: string[],
    areaLabel?: string | null,
  ) {
    const unique = await this.validateUsers(tx, tenantId, counterIds);
    const existing = await tx.stocktakeAssignment.findMany({
      where: { tenantId, stocktakeId },
      select: { id: true, userId: true },
    });
    const existingSet = new Set(existing.map((item) => item.userId));
    const desiredSet = new Set(unique);

    const removeIds = existing.filter((item) => !desiredSet.has(item.userId)).map((item) => item.id);
    if (removeIds.length > 0) {
      await tx.stocktakeAssignment.deleteMany({ where: { id: { in: removeIds }, tenantId } });
    }

    const addIds = unique.filter((userId) => !existingSet.has(userId));
    if (addIds.length > 0) {
      await tx.stocktakeAssignment.createMany({
        data: addIds.map((userId) => ({
          tenantId,
          stocktakeId,
          userId,
          areaLabel: areaLabel?.trim() || null,
        })),
      });
    }

    if (areaLabel !== undefined) {
      await tx.stocktakeAssignment.updateMany({
        where: { tenantId, stocktakeId },
        data: { areaLabel: areaLabel?.trim() || null },
      });
    }
  }

  private async loadOneRow(tenantId: string, branchId: string, id: string, client: Prisma.TransactionClient = this.prisma) {
    const row = await client.stocktake.findFirst({
      where: { id, tenantId, branchId },
      include: STOCKTAKE_INCLUDE,
    });
    if (!row) throw new NotFoundException("Stocktake not found");
    return row;
  }

  private async movementMapForRow(
    row: StocktakeRow,
    client: Prisma.TransactionClient = this.prisma,
  ): Promise<Map<string, MovementSummary>> {
    const snapshotAt = row.snapshotAt ?? row.frozenAt;
    const result = new Map<string, MovementSummary>();
    if (!snapshotAt || row.lines.length === 0) return result;

    const batchIds = [...new Set(row.lines.map((line) => line.batchId))];
    const entries = await client.stockLedger.findMany({
      where: {
        tenantId: row.tenantId,
        branchId: row.branchId,
        batchId: { in: batchIds },
        occurredAt: { gt: snapshotAt },
        movementType: { notIn: NON_PHYSICAL_MOVEMENTS },
      },
      select: {
        id: true,
        batchId: true,
        movementType: true,
        referenceType: true,
        referenceId: true,
        qtyDelta: true,
        reason: true,
        occurredAt: true,
      },
      orderBy: { occurredAt: "asc" },
    });

    for (const entry of entries) {
      if (!entry.batchId) continue;
      const current = result.get(entry.batchId) ?? { delta: 0, refs: [] };
      current.delta += entry.qtyDelta;
      current.refs.push({
        id: entry.id,
        movementType: entry.movementType,
        referenceType: entry.referenceType,
        referenceId: entry.referenceId,
        qtyDelta: entry.qtyDelta,
        reason: entry.reason ?? null,
        occurredAt: entry.occurredAt.toISOString(),
      });
      result.set(entry.batchId, current);
    }
    return result;
  }

  private async loadActivity(tenantId: string, branchId: string, stocktakeId: string) {
    const rows = await this.prisma.auditEvent.findMany({
      where: {
        tenantId,
        branchId,
        entityName: "stocktake",
        entityId: stocktakeId,
      },
      select: {
        id: true,
        eventName: true,
        createdAt: true,
        payload: true,
        actor: { select: { id: true, fullName: true } },
      },
      orderBy: { createdAt: "asc" },
    });

    return rows.map((row) => ({
      id: row.id,
      eventName: row.eventName,
      createdAt: row.createdAt.toISOString(),
      actor: row.actor,
      payload: row.payload,
    }));
  }

  private summarize(
    row: StocktakeRow,
    flags: RoleFlags,
    movementMap: Map<string, MovementSummary>,
  ) {
    const blindRestricted = this.isBlindRestricted(row, flags);
    let countedLineCount = 0;
    let varianceLineCount = 0;
    let varianceUnitsIn = 0;
    let varianceUnitsOut = 0;
    let varianceValueApprox = 0;
    let totalSnapshotQty = 0;
    let totalCountedQty = 0;

    for (const line of row.lines) {
      const snapshotQty =
        row.snapshotLines.find((snapshot) => snapshot.lineId === line.id)?.snapshotQty ?? line.systemQty;
      totalSnapshotQty += snapshotQty;
      if (line.countedQty != null) {
        countedLineCount += 1;
        totalCountedQty += line.countedQty;
      }
      if (blindRestricted) continue;
      const expectedAtReview = expectedAtCount(snapshotQty, movementMap.get(line.batchId), line.countedAt);
      const adjustedVariance =
        line.countedQty == null ? null : line.countedQty - expectedAtReview;
      if (!adjustedVariance) continue;
      varianceLineCount += 1;
      if (adjustedVariance > 0) varianceUnitsIn += adjustedVariance;
      else varianceUnitsOut += Math.abs(adjustedVariance);
      varianceValueApprox += adjustedVariance * Number(line.batch.costPrice);
    }

    return {
      lineCount: row.lines.length,
      countedLineCount,
      uncountedLineCount: row.lines.length - countedLineCount,
      progressPct:
        row.lines.length === 0 ? 0 : Math.min(100, Math.round((countedLineCount / row.lines.length) * 100)),
      totalSnapshotQty: blindRestricted ? null : totalSnapshotQty,
      totalCountedQty,
      varianceLineCount: blindRestricted ? null : varianceLineCount,
      varianceUnitsIn: blindRestricted ? null : varianceUnitsIn,
      varianceUnitsOut: blindRestricted ? null : varianceUnitsOut,
      varianceUnitsNet: blindRestricted ? null : varianceUnitsIn - varianceUnitsOut,
      // What the variance is worth is a cost figure, so it follows the cost permission — a
      // count is units, and a clerk counting them is not owed the money behind them.
      varianceValueApprox:
        blindRestricted || !flags.canViewCost
          ? null
          : Math.round(varianceValueApprox * 100) / 100,
    };
  }

  private async mapRow(row: StocktakeRow, flags: RoleFlags, withActivity = false) {
    const movementMap = await this.movementMapForRow(row);
    const summary = this.summarize(row, flags, movementMap);
    const blindRestricted = this.isBlindRestricted(row, flags);
    const snapshotByLineId = new Map(row.snapshotLines.map((item) => [item.lineId, item]));

    const lines = [...row.lines]
      .sort((a, b) => {
        const byName = a.product.name.localeCompare(b.product.name);
        if (byName !== 0) return byName;
        return a.batch.batchNo.localeCompare(b.batch.batchNo);
      })
      .map((line) => {
        const snapshotQty = snapshotByLineId.get(line.id)?.snapshotQty ?? line.systemQty;
        const movementSummary = movementMap.get(line.batchId) ?? { delta: 0, refs: [] };
        const { beforeCount, afterCount } = movementsAtCount(movementSummary, line.countedAt);
        const expectedAtReview = snapshotQty + beforeCount;
        const adjustedVariance =
          line.countedQty == null ? null : line.countedQty - expectedAtReview;

        return {
          id: line.id,
          productId: line.productId,
          batchId: line.batchId,
          systemQty: blindRestricted ? null : snapshotQty,
          snapshotQty: blindRestricted ? null : snapshotQty,
          countedQty: line.countedQty,
          varianceQty: blindRestricted ? null : adjustedVariance,
          adjustedVariance: blindRestricted ? null : adjustedVariance,
          /** Movements between the snapshot and this line's count: already off the shelf. */
          movementDeltaSinceSnapshot: blindRestricted ? null : beforeCount,
          /** Movements after the count. Posting keeps them, so they are not part of the variance. */
          movementDeltaAfterCount: blindRestricted ? null : afterCount,
          expectedAtReview: blindRestricted ? null : expectedAtReview,
          countStatus: line.status,
          condition: line.condition,
          note: line.note,
          reviewReason: blindRestricted ? null : line.reviewReason,
          reviewResolution: blindRestricted ? null : line.reviewResolution,
          reviewNote: blindRestricted ? null : line.reviewNote,
          countedAt: toIso(line.countedAt),
          reviewedAt: toIso(line.reviewedAt),
          approvedAt: toIso(line.approvedAt),
          postedAt: toIso(line.postedAt),
          product: line.product,
          batch: {
            id: line.batch.id,
            batchNo: line.batch.batchNo,
            expiryDate: line.batch.expiryDate.toISOString(),
            isQuarantined: line.batch.isQuarantined,
            costPrice: flags.canViewCost ? Number(line.batch.costPrice) : null,
          },
          movementRefs: blindRestricted ? [] : movementSummary.refs,
          countEntries: line.countEntries.map((entry) => ({
            id: entry.id,
            countedQty: entry.countedQty,
            condition: entry.condition,
            note: entry.note,
            isRecount: entry.isRecount,
            countedAt: entry.countedAt.toISOString(),
            counter: entry.counter,
          })),
        };
      });

    return {
      id: row.id,
      approvalReview: flags.canReview && !blindRestricted && [StocktakeStatus.under_review, StocktakeStatus.approved].includes(row.status as "under_review" | "approved")
        ? { expectedVersion: row.approvalVersion, expectedDigest: stocktakeApprovalMaterial(row).digest }
        : null,
      executionApprovalId: row.executionApprovalId,
      stocktakeNumber: row.stocktakeNumber,
      status: row.status,
      scope: row.scope,
      movementMode: row.movementMode,
      blindCount: row.blindCount,
      frozenAt: toIso(row.frozenAt),
      snapshotAt: toIso(row.snapshotAt),
      scheduledFor: toIso(row.scheduledFor),
      expectedCompletionAt: toIso(row.expectedCompletionAt),
      nearExpiryDays: row.nearExpiryDays,
      title: row.title,
      areaLabel: row.areaLabel,
      notes: row.notes,
      countedBy: row.countedBy,
      reviewerId: row.reviewerId,
      approvedBy: row.approvedBy,
      postedBy: row.postedBy,
      completedBy: row.completedBy,
      startedAt: toIso(row.startedAt),
      submittedAt: toIso(row.submittedAt),
      reviewStartedAt: toIso(row.reviewStartedAt),
      approvedAt: toIso(row.approvedAt),
      postedAt: toIso(row.postedAt),
      completedAt: toIso(row.completedAt),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      counter: row.counter,
      // The rule approve() enforces — anyone who counted, creator included, is asking for the
      // count to be approved — said up front, so Approve can be disabled with its reason.
      // Review follows the same rule, so Start review is disabled with this reason too.
      selfApprovalBlocked:
        !flags.canSelfApprove && this.countersOf(row).includes(flags.userId),
      reviewer: row.reviewer,
      approver: row.approver,
      poster: row.poster,
      completer: row.completer,
      assignments: row.assignments.map((assignment) => ({
        id: assignment.id,
        areaLabel: assignment.areaLabel,
        user: assignment.user,
      })),
      lines,
      postings: row.postings.map((posting) => ({
        id: posting.id,
        postedBy: posting.postedBy,
        postedAt: posting.postedAt.toISOString(),
        note: posting.note,
        lines: posting.lines.map((line) => ({
          id: line.id,
          lineId: line.lineId,
          qtyDelta: line.qtyDelta,
          movementType: line.movementType,
          ledgerReferenceId: line.ledgerReferenceId,
          reason: line.reason,
        })),
      })),
      ...summary,
      activity: withActivity ? await this.loadActivity(row.tenantId, row.branchId, row.id) : undefined,
      permissions: flags,
    };
  }

  async list(tenantId: string, branchId: string, access: ActorAccess) {
    const rows = await this.prisma.stocktake.findMany({
      where: { tenantId, branchId },
      include: STOCKTAKE_INCLUDE,
      orderBy: [{ scheduledFor: "asc" }, { createdAt: "desc" }],
    });
    const flags = roleFlags(access);
    return Promise.all(rows.map((row) => this.mapRow(row, flags)));
  }

  async getOne(tenantId: string, branchId: string, id: string, access: ActorAccess) {
    const row = await this.loadOneRow(tenantId, branchId, id);
    return this.mapRow(row, roleFlags(access), true);
  }

  async create(tenantId: string, branchId: string, userId: string, dto: CreateStocktakeDto, access: ActorAccess) {
    if (!roleFlags(access).canWrite) {
      throw new ForbiddenException("You do not have permission to create stocktakes");
    }

    if (dto.movementMode === "freeze_transactions") {
      // Offered once and stored, but nothing ever stopped sales or receipts during the count.
      throw new BadRequestException(
        "Freezing sales during a stocktake isn't available yet. Counts reconcile against movements made while counting.",
      );
    }
    const seedLines = dto.seedLines !== false;
    const scope = dto.scope ?? StocktakeScope.full;
    const blindCount = dto.blindCount === true;
    const nearExpiryDays = scope === StocktakeScope.near_expiry ? (dto.nearExpiryDays ?? 90) : null;
    const scheduledFor = dto.scheduledFor ? new Date(dto.scheduledFor) : null;
    const expectedCompletionAt = dto.expectedCompletionAt ? new Date(dto.expectedCompletionAt) : null;
    if (scheduledFor && expectedCompletionAt && expectedCompletionAt < scheduledFor) {
      throw new BadRequestException("Expected completion must be after scheduled time");
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const stocktakeNumber = await nextDocumentNumber(tx, tenantId, branchId, "stocktake", "ST-");
      const stocktake = await tx.stocktake.create({
        data: {
          tenantId,
          branchId,
          stocktakeNumber,
          status: scheduledFor ? StocktakeStatus.scheduled : StocktakeStatus.draft,
          scope,
          blindCount,
          movementMode: "continue_and_reconcile",
          nearExpiryDays,
          title: dto.title?.trim() || null,
          areaLabel: dto.areaLabel?.trim() || null,
          notes: dto.notes?.trim() || null,
          countedBy: userId,
          reviewerId: dto.reviewerId ?? null,
          scheduledFor,
          expectedCompletionAt,
        },
      });

      const counterIds = dto.counterIds?.length ? dto.counterIds : [userId];
      await this.syncAssignments(tx, tenantId, stocktake.id, counterIds, dto.areaLabel);

      if (seedLines) {
        const seed = await this.resolveSeedBatches(tx, tenantId, branchId, dto);
        if (seed.length > 0) {
          await tx.stocktakeLine.createMany({
            data: seed.map((line) => ({
              tenantId,
              stocktakeId: stocktake.id,
              productId: line.productId,
              batchId: line.id,
              systemQty: line.systemQty,
            })),
          });
        }
      }
      return stocktake;
    });

    await this.audit.log({
      tenantId,
      branchId,
      actorUserId: userId,
      eventName: "stocktake.created",
      entityName: "stocktake",
      entityId: created.id,
      payload: {
        stocktakeNumber: created.stocktakeNumber,
        scope,
        blindCount,
        scheduledFor: scheduledFor?.toISOString() ?? null,
      },
    });

    return this.getOne(tenantId, branchId, created.id, access);
  }

  async updateHeader(
    tenantId: string,
    branchId: string,
    userId: string,
    id: string,
    dto: UpdateStocktakeDto,
    access: ActorAccess,
  ) {
    if (!roleFlags(access).canWrite) {
      throw new ForbiddenException("You do not have permission to update stocktakes");
    }
    const row = await this.loadOneRow(tenantId, branchId, id);
    this.assertHeaderEditable(row.status);

    await this.prisma.$transaction(async (tx) => {
      await tx.stocktake.update({
        where: { id, tenantId, branchId },
        data: {
          ...(dto.title !== undefined ? { title: dto.title?.trim() || null } : {}),
          ...(dto.areaLabel !== undefined ? { areaLabel: dto.areaLabel?.trim() || null } : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes?.trim() || null } : {}),
          ...(dto.scheduledFor !== undefined
            ? { scheduledFor: dto.scheduledFor ? new Date(dto.scheduledFor) : null }
            : {}),
          ...(dto.expectedCompletionAt !== undefined
            ? {
                expectedCompletionAt: dto.expectedCompletionAt
                  ? new Date(dto.expectedCompletionAt)
                  : null,
              }
            : {}),
          ...(dto.reviewerId !== undefined ? { reviewerId: dto.reviewerId || null } : {}),
        },
      });
      if (dto.counterIds) {
        await this.syncAssignments(tx, tenantId, id, dto.counterIds, dto.areaLabel);
      } else if (dto.areaLabel !== undefined) {
        await tx.stocktakeAssignment.updateMany({
          where: { stocktakeId: id, tenantId },
          data: { areaLabel: dto.areaLabel?.trim() || null },
        });
      }
    });

    await this.audit.log({
      tenantId,
      branchId,
      actorUserId: userId,
      eventName: "stocktake.updated",
      entityName: "stocktake",
      entityId: id,
      payload: { fields: Object.keys(dto) },
    });

    return this.getOne(tenantId, branchId, id, access);
  }

  async addLines(
    tenantId: string,
    branchId: string,
    userId: string,
    id: string,
    dto: AddStocktakeLinesDto,
    access: ActorAccess,
  ) {
    if (!roleFlags(access).canWrite) {
      throw new ForbiddenException("You do not have permission to add stocktake lines");
    }
    const row = await this.loadOneRow(tenantId, branchId, id);
    if (!PRE_REVIEW_STATUSES.includes(row.status)) {
      throw new BadRequestException("Lines can only be added before review");
    }

    const existing = new Set(row.lines.map((line) => line.batchId));
    const uniqueIds = [...new Set(dto.batchIds)].filter((batchId) => !existing.has(batchId));
    if (uniqueIds.length === 0) {
      return this.getOne(tenantId, branchId, id, access);
    }

    await this.prisma.$transaction(async (tx) => {
      const batches = await tx.batch.findMany({
        where: { tenantId, branchId, id: { in: uniqueIds } },
        select: { id: true, productId: true },
      });
      if (batches.length !== uniqueIds.length) {
        throw new BadRequestException("One or more batches are invalid for this branch");
      }

      const onHand = await onHandByBatch(
        tx,
        tenantId,
        batches.map((batch) => batch.id),
      );
      for (const batch of batches) {
        const systemQty = onHand.get(batch.id) ?? 0;
        const line = await tx.stocktakeLine.create({
          data: {
            tenantId,
            stocktakeId: id,
            productId: batch.productId,
            batchId: batch.id,
            systemQty,
          },
        });
        if (row.snapshotAt) {
          await tx.stocktakeSnapshotLine.create({
            data: {
              tenantId,
              stocktakeId: id,
              lineId: line.id,
              productId: batch.productId,
              batchId: batch.id,
              snapshotQty: systemQty,
            },
          });
        }
      }
    });

    await this.audit.log({
      tenantId,
      branchId,
      actorUserId: userId,
      eventName: "stocktake.lines_added",
      entityName: "stocktake",
      entityId: id,
      payload: { added: uniqueIds.length },
    });

    return this.getOne(tenantId, branchId, id, access);
  }

  async removeLines(
    tenantId: string,
    branchId: string,
    userId: string,
    id: string,
    dto: RemoveStocktakeLinesDto,
    access: ActorAccess,
  ) {
    if (!roleFlags(access).canWrite) {
      throw new ForbiddenException("You do not have permission to remove stocktake lines");
    }
    const row = await this.loadOneRow(tenantId, branchId, id);
    if (!PRE_REVIEW_STATUSES.includes(row.status)) {
      throw new BadRequestException("Lines can only be removed before review");
    }

    await this.prisma.stocktakeLine.deleteMany({
      where: { stocktakeId: id, tenantId, batchId: { in: dto.batchIds } },
    });

    await this.audit.log({
      tenantId,
      branchId,
      actorUserId: userId,
      eventName: "stocktake.lines_removed",
      entityName: "stocktake",
      entityId: id,
      payload: { removed: dto.batchIds.length },
    });

    return this.getOne(tenantId, branchId, id, access);
  }

  async upsertLines(
    tenantId: string,
    branchId: string,
    userId: string,
    id: string,
    dto: UpsertStocktakeLinesDto,
    access: ActorAccess,
  ) {
    if (!roleFlags(access).canWrite) {
      throw new ForbiddenException("You do not have permission to count stocktake lines");
    }
    await this.prisma.$transaction(async (tx) => {
      // Lock the count and read it under the lock (review on #283): the counter, phones and the
      // web all enter lines now, and a submit takes the same lock, so no line lands after it.
      await this.lockStocktake(tx, tenantId, branchId, id);
      const row = await this.loadOneRow(tenantId, branchId, id, tx);
      this.assertLineEditable(row.status);
      const lineByBatchId = new Map(row.lines.map((line) => [line.batchId, line]));

      // Stamp the count with the database clock, the same one that stamps stock movements
      // (occurred_at defaults to now()), so "before/after the count" never depends on app clock skew.
      // The DB clock, as UTC wall time: the columns are `timestamp` (no zone) holding UTC, and the
      // driver reads `now()`'s timestamptz shifted by the server's timezone, so on a server not
      // set to UTC every count landed hours off and later sales counted as before it.
      const [{ now }] = await tx.$queryRaw<Array<{ now: Date }>>`SELECT (now() AT TIME ZONE 'UTC') AS now`;
      for (const input of dto.lines) {
        const existing = lineByBatchId.get(input.batchId);
        if (!existing) {
          throw new BadRequestException(`Batch ${input.batchId} is not part of this stocktake`);
        }
        const priorEntries = await tx.stocktakeCountEntry.count({
          where: { lineId: existing.id },
        });
        await tx.stocktakeLine.update({
          where: { id: existing.id, tenantId },
          data: {
            countedQty: input.countedQty,
            varianceQty: input.countedQty - existing.systemQty,
            condition: input.condition ?? StocktakeCondition.saleable,
            note: input.note?.trim() || null,
            countedAt: now,
            status:
              existing.status === StocktakeCountStatus.recount_requested || priorEntries > 0
                ? StocktakeCountStatus.recounted
                : StocktakeCountStatus.counted,
          },
        });
        await tx.stocktakeCountEntry.create({
          data: {
            tenantId,
            stocktakeId: id,
            lineId: existing.id,
            countedQty: input.countedQty,
            condition: input.condition ?? StocktakeCondition.saleable,
            note: input.note?.trim() || null,
            countedBy: userId,
            countedAt: now,
            isRecount:
              existing.status === StocktakeCountStatus.recount_requested || priorEntries > 0,
          },
        });
      }
    });

    await this.audit.log({
      tenantId,
      branchId,
      actorUserId: userId,
      eventName: "stocktake.counts_saved",
      entityName: "stocktake",
      entityId: id,
      payload: { lineCount: dto.lines.length },
    });

    return this.getOne(tenantId, branchId, id, access);
  }

  async schedule(
    tenantId: string,
    branchId: string,
    userId: string,
    id: string,
    access: ActorAccess,
  ) {
    if (!roleFlags(access).canWrite) {
      throw new ForbiddenException("You do not have permission to schedule stocktakes");
    }
    const row = await this.loadOneRow(tenantId, branchId, id);
    if (row.status !== StocktakeStatus.draft) {
      throw new BadRequestException("Only draft stocktakes can be scheduled");
    }
    if (!row.scheduledFor) {
      throw new BadRequestException("Set a scheduled time before scheduling the stocktake");
    }

    await this.prisma.stocktake.update({
      where: { id, tenantId, branchId },
      data: { status: StocktakeStatus.scheduled },
    });

    await this.audit.log({
      tenantId,
      branchId,
      actorUserId: userId,
      eventName: "stocktake.scheduled",
      entityName: "stocktake",
      entityId: id,
      payload: { scheduledFor: row.scheduledFor?.toISOString() ?? null },
    });

    return this.getOne(tenantId, branchId, id, access);
  }

  /**
   * D-W3 / W5 #67: starting, submitting and completing a count are counter work. At a branch live
   * on PharmaCeylon POS the browser routes refuse them (`TERMINAL_REQUIRED`); the counter sends
   * them as signed commands, which call the `*InTransaction` cores directly. Before go-live, and
   * during an owner's fallback when the web is the branch's system, the browser still may.
   */
  async assertBrowserMayCount(tenantId: string, branchId: string, db: Prisma.TransactionClient = this.prisma) {
    const branch = await db.branch.findFirst({
      where: { id: branchId, tenantId },
      select: POS_ROLLOUT_SELECT,
    });
    if (!branch) throw new NotFoundException("Branch not found");
    if (resolvePosRollout(branch).state === "live") denied("TERMINAL_REQUIRED");
  }

  async start(
    tenantId: string,
    branchId: string,
    userId: string,
    id: string,
    access: ActorAccess,
  ) {
    // The browser route: refused at a live branch, checked in the same transaction as the start.
    await this.prisma.$transaction(async (tx) => {
      await this.assertBrowserMayCount(tenantId, branchId, tx);
      return this.startInTransaction(tx, tenantId, branchId, userId, id, access);
    });
    return this.getOne(tenantId, branchId, id, access);
  }

  /**
   * Freezes the baseline and opens the count. A second start of a count already open (another
   * counter, or a resend) changes nothing and says so (`applied: false`).
   */
  async startInTransaction(
    tx: Prisma.TransactionClient,
    tenantId: string,
    branchId: string,
    userId: string,
    id: string,
    access: ActorAccess,
    command?: CommandProvenance,
  ) {
    if (!roleFlags(access).canWrite) {
      throw new ForbiddenException("You do not have permission to start stocktakes");
    }
    await this.lockStocktake(tx, tenantId, branchId, id);
    const row = await this.loadOneRow(tenantId, branchId, id, tx);
    if (row.status === StocktakeStatus.counting) return { applied: false };
    if (!STARTABLE_STATUSES.includes(row.status)) {
      throw new BadRequestException("Only draft or scheduled stocktakes can be started");
    }
    if (row.lines.length === 0) {
      throw new BadRequestException("Add at least one line before starting");
    }

    const now = new Date();
    {
      const onHand = await onHandByBatch(
        tx,
        tenantId,
        row.lines.map((line) => line.batchId),
      );
      for (const line of row.lines) {
        const systemQty = onHand.get(line.batchId) ?? 0;
        await tx.stocktakeLine.update({
          where: { id: line.id, tenantId },
          data: {
            systemQty,
            varianceQty: line.countedQty == null ? null : line.countedQty - systemQty,
            status: line.countedQty == null ? StocktakeCountStatus.pending : StocktakeCountStatus.counted,
          },
        });

        const existingSnapshot = await tx.stocktakeSnapshotLine.findUnique({
          where: { lineId: line.id },
          select: { id: true },
        });
        if (!existingSnapshot) {
          await tx.stocktakeSnapshotLine.create({
            data: {
              tenantId,
              stocktakeId: id,
              lineId: line.id,
              productId: line.productId,
              batchId: line.batchId,
              snapshotQty: systemQty,
            },
          });
        }
      }

      await tx.stocktake.update({
        where: { id, tenantId, branchId },
        data: {
          status: StocktakeStatus.counting,
          frozenAt: now,
          snapshotAt: row.snapshotAt ?? now,
          startedAt: row.startedAt ?? now,
        },
      });
    }

    await this.audit.log({
      tenantId,
      branchId,
      actorUserId: userId,
      eventName: "stocktake.started",
      entityName: "stocktake",
      entityId: id,
      payload: { snapshotAt: now.toISOString(), ...(command ? { command } : {}) },
    }, tx);
    return { applied: true };
  }

  /** The signed counter commands (W5 #67): authority read live, in the command's transaction. */
  async countStepInTransaction(
    tx: Prisma.TransactionClient,
    user: RequestUser,
    branchId: string,
    step: "start" | "submit" | "complete",
    id: string,
    command: CommandProvenance,
  ) {
    const actor = await this.access.resolveLive(user, branchId, tx);
    if (step === "start") return this.startInTransaction(tx, user.tenantId, branchId, user.userId, id, actor, command);
    if (step === "submit") return this.submitInTransaction(tx, user.tenantId, branchId, user.userId, id, actor, command);
    return this.completeInTransaction(tx, user.tenantId, branchId, user.userId, actor, id, command);
  }

  private async lockStocktake(tx: Prisma.TransactionClient, tenantId: string, branchId: string, id: string) {
    await tx.$queryRaw`SELECT id FROM stocktake WHERE tenant_id = ${tenantId}::uuid AND branch_id = ${branchId}::uuid AND id = ${id}::uuid FOR UPDATE`;
  }

  async submit(
    tenantId: string,
    branchId: string,
    userId: string,
    id: string,
    access: ActorAccess,
  ) {
    await this.prisma.$transaction(async (tx) => {
      await this.assertBrowserMayCount(tenantId, branchId, tx);
      return this.submitInTransaction(tx, tenantId, branchId, userId, id, access);
    });
    return this.getOne(tenantId, branchId, id, access);
  }

  /** Closes the count for review. Submitting a count already submitted changes nothing. */
  async submitInTransaction(
    tx: Prisma.TransactionClient,
    tenantId: string,
    branchId: string,
    userId: string,
    id: string,
    access: ActorAccess,
    command?: CommandProvenance,
  ) {
    if (!roleFlags(access).canWrite) {
      throw new ForbiddenException("You do not have permission to submit stocktakes");
    }
    await this.lockStocktake(tx, tenantId, branchId, id);
    const row = await this.loadOneRow(tenantId, branchId, id, tx);
    if (row.status === StocktakeStatus.submitted) return { applied: false };
    this.assertLineEditable(row.status);
    if (row.lines.some((line) => line.countedQty == null)) {
      throw new BadRequestException("Count all lines before submitting");
    }

    const now = new Date();
    await tx.stocktake.update({
      where: { id, tenantId, branchId },
      data: { status: StocktakeStatus.submitted, submittedAt: now },
    });
    await tx.stocktakeLine.updateMany({
      where: { stocktakeId: id, tenantId, countedQty: { not: null } },
      data: { status: StocktakeCountStatus.submitted },
    });

    await this.audit.log({
      tenantId,
      branchId,
      actorUserId: userId,
      eventName: "stocktake.submitted",
      entityName: "stocktake",
      entityId: id,
      ...(command ? { payload: { command } } : {}),
    }, tx);
    return { applied: true };
  }

  async startReview(
    tenantId: string,
    branchId: string,
    userId: string,
    id: string,
    access: ActorAccess,
  ) {
    const row = await this.loadOneRow(tenantId, branchId, id);
    this.assertMayReview(access, row);
    if (row.status !== StocktakeStatus.submitted) {
      throw new BadRequestException("Only submitted stocktakes can enter review");
    }
    const now = new Date();
    await this.prisma.stocktake.update({
      where: { id, tenantId, branchId },
      data: {
        status: StocktakeStatus.under_review,
        reviewStartedAt: now,
        reviewerId: row.reviewerId ?? userId,
      },
    });

    await this.audit.log({
      tenantId,
      branchId,
      actorUserId: userId,
      eventName: "stocktake.review_started",
      entityName: "stocktake",
      entityId: id,
    });

    return this.getOne(tenantId, branchId, id, access);
  }

  async reviewLines(
    tenantId: string,
    branchId: string,
    userId: string,
    id: string,
    dto: ReviewStocktakeLinesDto,
    access: ActorAccess,
  ) {
    const row = await this.loadOneRow(tenantId, branchId, id);
    this.assertMayReview(access, row);
    if (!REVIEWABLE_LINE_STATUSES.includes(row.status)) {
      throw new BadRequestException("Review details can only be edited during review or approval");
    }

    const existing = new Map(row.lines.map((line) => [line.id, line]));
    await this.prisma.$transaction(async (tx) => {
      for (const input of dto.lines) {
        const line = existing.get(input.lineId);
        if (!line) throw new BadRequestException("Invalid stocktake line");
        await tx.stocktakeLine.update({
          where: { id: line.id, tenantId },
          data: {
            reviewReason: input.reviewReason ?? null,
            reviewResolution: input.reviewResolution?.trim() || null,
            reviewNote: input.reviewNote?.trim() || null,
            reviewedBy: userId,
            reviewedAt: new Date(),
            status: StocktakeCountStatus.reviewed,
          },
        });
      }
    });

    await this.audit.log({
      tenantId,
      branchId,
      actorUserId: userId,
      eventName: "stocktake.lines_reviewed",
      entityName: "stocktake",
      entityId: id,
      payload: { lineCount: dto.lines.length },
    });

    return this.getOne(tenantId, branchId, id, access);
  }

  async requestRecount(
    tenantId: string,
    branchId: string,
    userId: string,
    id: string,
    dto: RequestRecountDto,
    access: ActorAccess,
  ) {
    const row = await this.loadOneRow(tenantId, branchId, id);
    this.assertMayReview(access, row);
    if (row.status !== StocktakeStatus.under_review) {
      throw new BadRequestException("Recounts can only be requested during review");
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.stocktake.update({
        where: { id, tenantId, branchId },
        data: { status: StocktakeStatus.counting },
      });
      await tx.stocktakeLine.updateMany({
        where: { id: { in: dto.lineIds }, stocktakeId: id, tenantId },
        data: {
          countedQty: null,
          countedAt: null,
          status: StocktakeCountStatus.recount_requested,
          reviewNote: dto.note?.trim() || null,
        },
      });
    });

    await this.audit.log({
      tenantId,
      branchId,
      actorUserId: userId,
      eventName: "stocktake.recount_requested",
      entityName: "stocktake",
      entityId: id,
      payload: { lineIds: dto.lineIds, note: dto.note?.trim() || null },
    });

    return this.getOne(tenantId, branchId, id, access);
  }

  /** Approval authorizes exact reviewed material; it never posts stock or closes the count. */
  async approve(user: RequestUser, branchId: string, id: string, input: ApproveStocktakeDto) {
    const tenantId = user.tenantId;
    const access = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM stocktake WHERE tenant_id = ${tenantId}::uuid AND branch_id = ${branchId}::uuid AND id = ${id}::uuid FOR UPDATE`;
      const row = await this.loadOneRow(tenantId, branchId, id, tx);
      if (![StocktakeStatus.under_review, StocktakeStatus.approved].includes(row.status as "under_review" | "approved"))
        throw new BadRequestException("Only reviewed stocktakes can be approved");
      const actor = await this.access.resolveLive(user, branchId, tx);
      this.assertMayReview(actor, row);
      await this.assertReadyForApproval(row, tx);
      const evidence = await this.approvals.issue(tx, user, branchId, "stocktake.post", id, {
        ...input, reason: "Reviewed stocktake count and condition", expiresAt: null,
      });
      if (row.status === StocktakeStatus.approved && row.executionApprovalId === evidence.approvalId)
        return actor;
      const now = new Date();
      await tx.stocktake.update({
        where: { id, tenantId, branchId },
        data: { status: StocktakeStatus.approved, approvedBy: user.userId, approvedAt: now, executionApprovalId: evidence.approvalId },
      });
      await tx.stocktakeLine.updateMany({
        where: { stocktakeId: id, tenantId },
        data: { approvedBy: user.userId, approvedAt: now },
      });
      await this.audit.log({
        tenantId, branchId, actorUserId: user.userId, eventName: "stocktake.approved",
        entityName: "stocktake", entityId: id,
        payload: { approvalId: evidence.approvalId, documentVersion: evidence.document.documentVersion,
          documentDigest: evidence.document.documentDigest, requestedByUserId: row.countedBy,
          approvedByUserId: user.userId },
      }, tx);
      return actor;
    });
    return this.getOne(tenantId, branchId, id, access);
  }

  private async assertReadyForApproval(row: StocktakeRow, tx: Prisma.TransactionClient) {
    if (!row.lines.length || row.lines.some(line => line.countedQty == null))
      throw new BadRequestException("Count every line before approval");
    if (row.lines.some(line => line.status === StocktakeCountStatus.recount_requested))
      throw new BadRequestException("Cannot approve while lines are awaiting recount");
    const movementMap = await this.movementMapForRow(row, tx);
    const snapshots = new Map(row.snapshotLines.map(line => [line.lineId, line.snapshotQty]));
    if (row.lines.some(line => line.countedQty !== expectedAtCount(snapshots.get(line.id) ?? line.systemQty, movementMap.get(line.batchId), line.countedAt) && !line.reviewReason))
      throw new BadRequestException("Give a reason for every line whose count differs from what was expected");
  }

  /** Apply an approved count and quarantine through StockService, with its execution audit.
   * Terminal command/attendance enforcement is coordinated with P2, as for the other
   * existing stock routes. This split does not enable the production terminal cutover.
   */
  async post(user: RequestUser, branchId: string, id: string) {
    const { actor } = await this.prisma.$transaction(async (tx) => {
      await this.assertBrowserMayCount(user.tenantId, branchId, tx);
      return this.postInTransaction(tx, user, branchId, id);
    });
    return this.getOne(user.tenantId, branchId, id, actor);
  }

  /** Posting core shared by the browser route and the signed terminal executor. Runs in the
   * caller's READ COMMITTED transaction; `expectedApprovalId` pins the approval a signed command
   * carried, and `command` is verified provenance copied into the success audit.
   */
  async postInTransaction(
    tx: Prisma.TransactionClient,
    user: RequestUser,
    branchId: string,
    id: string,
    signed?: { expectedApprovalId: string; command: CommandProvenance },
  ) {
    const tenantId = user.tenantId;
    await tx.$queryRaw`SELECT id FROM stocktake WHERE tenant_id = ${tenantId}::uuid AND branch_id = ${branchId}::uuid AND id = ${id}::uuid FOR UPDATE`;
    const row = await this.loadOneRow(tenantId, branchId, id, tx);
    const actor = await this.access.resolveLive(user, branchId, tx);
    this.assertReviewer(actor);
    if (signed && row.executionApprovalId !== signed.expectedApprovalId)
      throw new ConflictException("Approval changed; refresh and review before posting");
    if (row.status === StocktakeStatus.posted || row.status === StocktakeStatus.completed)
      return { actor, approvalId: row.executionApprovalId, applied: false };
    if (row.status !== StocktakeStatus.approved)
      throw new BadRequestException("Only approved stocktakes can be posted");
    if (!row.executionApprovalId)
      throw new BadRequestException("Review and approve this count again before posting; no historical approval evidence is assumed");
    // Lock stock before final authority/approval checks, including after a lock wait.
    await this.stock.lockBatches(tx, tenantId, row.lines.map(line => line.batchId));
    await this.assertReadyForApproval(row, tx);
    const evidence = await this.approvals.requireForExecution(tx, user, branchId, "stocktake.post", id, row.executionApprovalId);
    const now = new Date();
    const result = await this.postAdjustments(tx, row, user.userId, now);
    await tx.stocktake.update({
      where: { id, tenantId, branchId },
      data: { status: StocktakeStatus.completed, postedBy: user.userId, postedAt: now, completedBy: user.userId, completedAt: now },
    });
    await this.audit.log({
      tenantId, branchId, actorUserId: user.userId, eventName: "stocktake.posted", entityName: "stocktake", entityId: id,
      payload: { ...result, approvalId: evidence.approvalId,
        requestedByUserId: evidence.document.requestedByUserId, approvedByUserId: evidence.approvedByUserId,
        executedByUserId: user.userId, documentVersion: evidence.document.documentVersion,
        ...(signed ? { command: signed.command } : {}) },
    }, tx);
    return { actor, approvalId: evidence.approvalId, applied: true };
  }

  /**
   * Post the difference each line found at its count, then quarantine what was counted as damaged, expired
   * or temperature-affected — those units are on the shelf but must not be sold. Runs inside the
   * caller's transaction, after it has claimed the stocktake.
   */
  private async postAdjustments(
    tx: Prisma.TransactionClient,
    row: StocktakeRow,
    userId: string,
    now: Date,
  ): Promise<{ adjustments: number; quarantined: number }> {
    const { tenantId, branchId, id } = row;
    const snapshotByLineId = new Map(row.snapshotLines.map((snapshot) => [snapshot.lineId, snapshot.snapshotQty]));
    const postingId = randomUUID();
    let adjustments = 0;
    let quarantined = 0;

    // Lock the counted batches, then read the movements since the snapshot: nothing can
    // change them between the variance being worked out and the adjustment being written.
    // Only the difference found at the count is posted, so what moved after it is kept.
    await this.stock.lockBatches(tx, tenantId, row.lines.map((line) => line.batchId));
    const movementMap = await this.movementMapForRow(row, tx);
    await tx.stocktakePosting.create({
      data: {
        id: postingId,
        tenantId,
        stocktakeId: id,
        postedBy: userId,
        postedAt: now,
        note: "Approved stocktake",
      },
    });
    const gains: Array<{ productId: string; batchId: string; qty: number; reason: string }> = [];
    const losses: Array<{ productId: string; batchId: string; qty: number; reason: string }> = [];
    for (const line of row.lines) {
      const snapshotQty = snapshotByLineId.get(line.id) ?? line.systemQty;
      const expected = expectedAtCount(snapshotQty, movementMap.get(line.batchId), line.countedAt);
      const adjustedVariance = line.countedQty == null ? 0 : line.countedQty - expected;
      await tx.stocktakeLine.update({
        where: { id: line.id, tenantId },
        data: {
          varianceQty: adjustedVariance,
          postedAt: now,
          status: StocktakeCountStatus.posted,
        },
      });
      if (adjustedVariance === 0) continue;
      adjustments += 1;
      const reason = this.adjustmentReason(row, line);
      (adjustedVariance > 0 ? gains : losses).push({
        productId: line.productId,
        batchId: line.batchId,
        qty: Math.abs(adjustedVariance),
        reason,
      });
      await tx.stocktakePostingLine.create({
        data: {
          tenantId,
          postingId,
          lineId: line.id,
          qtyDelta: adjustedVariance,
          movementType:
            adjustedVariance > 0
              ? StockMovementType.stocktake_in
              : StockMovementType.stocktake_out,
          ledgerReferenceId: id,
          reason,
          createdBy: userId,
        },
      });
    }
    const ctx = { tenantId, branchId, userId, referenceType: "stocktake", referenceId: id };
    await this.stock.receive(
      tx,
      ctx,
      gains.map((gain) => ({ ...gain, movementType: StockMovementType.stocktake_in })),
    );
    // The count is the physical truth, so a shortfall posts even if it leaves a transfer's
    // reservation uncovered — that transfer then refuses to ship and says why.
    await this.stock.issue(
      tx,
      ctx,
      losses.map((loss) => ({
        ...loss,
        movementType: StockMovementType.stocktake_out,
        from: "sellable_first" as const,
      })),
      { allowReservedShortfall: true },
    );

    // Counted as unfit to sell: hold those units back. Units the batch already has in
    // quarantine count towards it, so a batch already held isn't held twice.
    const unfit = row.lines.filter(
      (line) => (line.countedQty ?? 0) > 0 && UNFIT_CONDITIONS.has(line.condition),
    );
    if (unfit.length > 0) {
      const balances = await this.stock.balances(tx, tenantId, unfit.map((line) => line.batchId));
      const holds: QuarantineLine[] = [];
      for (const line of unfit) {
        const balance = balances.get(line.batchId);
        if (!balance) continue;
        const qty = Math.min((line.countedQty ?? 0) - balance.quarantined, balance.sellable);
        if (qty <= 0) continue;
        quarantined += qty;
        const reason = `Counted as ${CONDITION_LABELS[line.condition]} in stocktake ${row.stocktakeNumber}`;
        holds.push({
          productId: line.productId,
          batchId: line.batchId,
          qty,
          reasonCode:
            line.condition === StocktakeCondition.expired
              ? "expired"
              : line.condition === StocktakeCondition.damaged
                ? "damaged"
                : "inspection",
          reason,
        });
        await tx.stocktakePostingLine.create({
          data: {
            tenantId,
            postingId,
            lineId: line.id,
            qtyDelta: qty,
            movementType: StockMovementType.quarantine_hold,
            ledgerReferenceId: id,
            reason,
            createdBy: userId,
          },
        });
      }
      await this.stock.quarantine(tx, { tenantId, branchId, userId, referenceType: "stocktake", referenceId: id }, holds);
    }
    return { adjustments, quarantined };
  }

  private adjustmentReason(row: StocktakeRow, line: StocktakeRow["lines"][number]): string {
    const label = line.reviewReason ? VARIANCE_REASON_LABELS[line.reviewReason] : null;
    const detail = line.reviewNote?.trim() || line.reviewResolution?.trim() || line.note?.trim();
    const base = label ?? `Stocktake ${row.stocktakeNumber}`;
    return detail ? `${base} — ${detail}` : base;
  }

  async complete(
    tenantId: string,
    branchId: string,
    userId: string,
    access: ActorAccess,
    id: string,
  ) {
    await this.prisma.$transaction(async (tx) => {
      await this.assertBrowserMayCount(tenantId, branchId, tx);
      return this.completeInTransaction(tx, tenantId, branchId, userId, access, id);
    });
    return this.getOne(tenantId, branchId, id, access);
  }

  /** Legacy: closes a count posted before posting completed it. Completing twice changes nothing. */
  async completeInTransaction(
    tx: Prisma.TransactionClient,
    tenantId: string,
    branchId: string,
    userId: string,
    access: ActorAccess,
    id: string,
    command?: CommandProvenance,
  ) {
    this.assertReviewer(access);
    await this.lockStocktake(tx, tenantId, branchId, id);
    const row = await this.loadOneRow(tenantId, branchId, id, tx);
    if (row.status === StocktakeStatus.completed) return { applied: false };
    if (row.status !== StocktakeStatus.posted) {
      throw new BadRequestException("Only posted stocktakes can be completed");
    }
    const now = new Date();
    await tx.stocktake.update({
      where: { id, tenantId, branchId },
      data: {
        status: StocktakeStatus.completed,
        completedBy: userId,
        completedAt: now,
      },
    });

    await this.audit.log({
      tenantId,
      branchId,
      actorUserId: userId,
      eventName: "stocktake.completed",
      entityName: "stocktake",
      entityId: id,
      ...(command ? { payload: { command } } : {}),
    }, tx);
    return { applied: true };
  }

  async cancel(
    tenantId: string,
    branchId: string,
    userId: string,
    access: ActorAccess,
    id: string,
  ) {
    this.assertReviewer(access);
    const row = await this.loadOneRow(tenantId, branchId, id);
    if (!CANCELLABLE_STATUSES.includes(row.status)) {
      throw new BadRequestException("Only open stocktakes can be cancelled");
    }

    await this.prisma.stocktake.update({
      where: { id, tenantId, branchId },
      data: { status: StocktakeStatus.cancelled },
    });

    await this.audit.log({
      tenantId,
      branchId,
      actorUserId: userId,
      eventName: "stocktake.cancelled",
      entityName: "stocktake",
      entityId: id,
      payload: { previousStatus: row.status },
    });

    return this.getOne(tenantId, branchId, id, access);
  }
}
