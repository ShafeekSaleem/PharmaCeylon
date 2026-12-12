import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { NotificationCategory, Prisma, StockRequestStatus } from "@prisma/client";
import type { StockRequestView } from "@pharmaceylon/shared";
import { AuditService } from "../../audit/audit.service";
import { addDays, businessToday, safeTimeZone } from "../../common/business-date.util";
import { NotificationsService } from "../../notifications/notifications.service";
import { PrismaService } from "../../prisma/prisma.service";
import type { RequestUser } from "../../security/interfaces/authenticated-request.interface";
import type { CreateStockRequestDto, DeclineStockRequestDto } from "../dto/stock-request.dto";

type Tx = Prisma.TransactionClient;

const STOCK_REQUEST_INCLUDE = {
  product: { select: { id: true, sku: true, name: true } },
  fromBranch: { select: { id: true, name: true } },
  toBranch: { select: { id: true, name: true } },
  requester: { select: { id: true, fullName: true } },
  decider: { select: { id: true, fullName: true } },
  transfer: { select: { id: true, transferNumber: true, status: true } },
} as const;

type StockRequestRow = Prisma.StockRequestGetPayload<{ include: typeof STOCK_REQUEST_INCLUDE }>;

/** How long answered requests stay on the list ("recent" scope). */
const RECENT_DAYS = 30;

function toView(row: StockRequestRow): StockRequestView {
  return {
    id: row.id,
    status: row.status,
    qty: row.qty,
    neededBy: row.neededBy ? row.neededBy.toISOString().slice(0, 10) : null,
    note: row.note,
    requestedAt: row.requestedAt.toISOString(),
    decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
    declineReason: row.declineReason,
    product: row.product,
    fromBranch: row.fromBranch,
    toBranch: row.toBranch,
    requester: row.requester,
    decider: row.decider,
    transfer: row.transfer,
  };
}

/**
 * Marks an open request as answered by the transfer just created for it, inside the transfer's
 * own transaction. The request must be open, asked of the sending branch by the receiving branch,
 * and its product must be on the transfer: anything else is refused and the transfer rolls back.
 */
export async function claimStockRequestForTransfer(
  tx: Tx,
  input: {
    tenantId: string;
    stockRequestId: string;
    fromBranchId: string;
    toBranchId: string;
    productIds: ReadonlyArray<string>;
    transferId: string;
    userId: string;
  },
): Promise<{ requestedBy: string; productName: string }> {
  const request = await tx.stockRequest.findFirst({
    where: { id: input.stockRequestId, tenantId: input.tenantId },
    select: {
      fromBranchId: true,
      toBranchId: true,
      productId: true,
      requestedBy: true,
      product: { select: { name: true } },
    },
  });
  if (!request || request.fromBranchId !== input.fromBranchId || request.toBranchId !== input.toBranchId) {
    throw new BadRequestException("That stock request was not made of this branch by the destination branch");
  }
  if (!input.productIds.includes(request.productId)) {
    throw new BadRequestException(`The transfer must include ${request.product.name}, the product that was asked for`);
  }
  const claimed = await tx.stockRequest.updateMany({
    where: { id: input.stockRequestId, tenantId: input.tenantId, status: StockRequestStatus.open },
    data: {
      status: StockRequestStatus.sent,
      transferId: input.transferId,
      decidedBy: input.userId,
      decidedAt: new Date(),
    },
  });
  if (claimed.count !== 1) {
    throw new ConflictException("That stock request was already answered or cancelled — refresh to see it");
  }
  // N1 review S2: the sending branch's "asked for" notices close with the answer.
  await tx.notification.updateMany({
    where: {
      tenantId: input.tenantId,
      entityType: "stock_request",
      entityId: input.stockRequestId,
      requiresAction: true,
      resolvedAt: null,
    },
    data: { resolvedAt: new Date() },
  });
  return { requestedBy: request.requestedBy, productName: request.product.name };
}

@Injectable()
export class StockRequestsService {
  private readonly logger = new Logger(StockRequestsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /** `in`: what this branch asked others for. `out`: what others asked of this branch. */
  async list(
    tenantId: string,
    branchId: string,
    opts: { direction: "in" | "out"; scope?: "open" | "recent" },
  ): Promise<StockRequestView[]> {
    const side = opts.direction === "in" ? { toBranchId: branchId } : { fromBranchId: branchId };
    const since = new Date(Date.now() - RECENT_DAYS * 86_400_000);
    const rows = await this.prisma.stockRequest.findMany({
      where: {
        tenantId,
        ...side,
        ...(opts.scope === "recent"
          ? { OR: [{ status: StockRequestStatus.open }, { decidedAt: { gte: since } }] }
          : { status: StockRequestStatus.open }),
      },
      include: STOCK_REQUEST_INCLUDE,
      orderBy: [{ requestedAt: "desc" }],
      take: 200,
    });
    // Open ones first, then the answered ones, newest first within each.
    return rows
      .map(toView)
      .sort((a, b) => Number(b.status === "open") - Number(a.status === "open"));
  }

  async create(user: RequestUser, toBranchId: string, dto: CreateStockRequestDto): Promise<StockRequestView> {
    const tenantId = user.tenantId;
    if (dto.fromBranchId === toBranchId) {
      throw new BadRequestException("Ask another branch: this is the branch you are working at");
    }
    const [fromBranch, product, tenant] = await Promise.all([
      this.prisma.branch.findFirst({
        where: { id: dto.fromBranchId, tenantId, isActive: true },
        select: { id: true, name: true },
      }),
      this.prisma.product.findFirst({
        where: { id: dto.productId, tenantId },
        select: { id: true, name: true, isActive: true },
      }),
      this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { timezone: true } }),
    ]);
    if (!fromBranch) throw new NotFoundException("Branch not found");
    if (!product) throw new NotFoundException("Product not found");
    if (!product.isActive) throw new BadRequestException(`${product.name} is inactive, so it can't be requested`);

    let neededBy: Date | null = null;
    if (dto.neededBy?.trim()) {
      const d = new Date(dto.neededBy);
      neededBy = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
      const today = businessToday(safeTimeZone(tenant?.timezone));
      if (neededBy < today) throw new BadRequestException("The date it's needed by can't be in the past");
      if (neededBy > addDays(today, 366)) throw new BadRequestException("The date it's needed by is more than a year away");
    }

    let created: StockRequestRow;
    try {
      created = await this.prisma.$transaction(async (tx) => {
        const row = await tx.stockRequest.create({
          data: {
            tenantId,
            fromBranchId: fromBranch.id,
            toBranchId,
            productId: product.id,
            qty: dto.qty,
            neededBy,
            note: dto.note?.trim() || null,
            requestedBy: user.userId,
          },
          include: STOCK_REQUEST_INCLUDE,
        });
        await this.audit.log(
          {
            tenantId,
            branchId: toBranchId,
            actorUserId: user.userId,
            eventName: "stock_request.created",
            entityName: "stock_request",
            entityId: row.id,
            payload: { fromBranchId: fromBranch.id, productId: product.id, qty: dto.qty },
          },
          tx,
        );
        return row;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException(`You already asked ${fromBranch.name} for ${product.name} — that request is still open`);
      }
      throw error;
    }

    await this.safely(() =>
      this.notifications.notifyByPermission(
        tenantId,
        "transfers.manage",
        NotificationCategory.transfers,
        {
          title: `${created.toBranch.name} asked for ${created.qty} × ${product.name}`,
          message: created.note ?? undefined,
          actionLabel: "Send or decline",
          actionHref: `/transfers?tab=out&request=${created.id}`,
          entityType: "stock_request",
          entityId: created.id,
          eventKey: `stock_request:${created.id}:requested`,
          requiresAction: true,
        },
        user.userId,
        { branchId: fromBranch.id },
      ),
    );
    return toView(created);
  }

  /** The asking branch withdraws an open request. */
  async cancel(user: RequestUser, toBranchId: string, id: string): Promise<StockRequestView> {
    return this.close(user, id, { toBranchId }, StockRequestStatus.cancelled, null);
  }

  /** The branch asked says no, with a reason the asking branch will read. */
  async decline(
    user: RequestUser,
    fromBranchId: string,
    id: string,
    dto: DeclineStockRequestDto,
  ): Promise<StockRequestView> {
    const reason = dto.reason.trim();
    if (!reason) throw new BadRequestException("Say why, so the other branch knows what to do next");
    const row = await this.close(user, id, { fromBranchId }, StockRequestStatus.declined, reason);
    await this.safely(() =>
      this.notifications.notifyUser(
        user.tenantId,
        row.requester.id,
        NotificationCategory.transfers,
        {
          title: `${row.fromBranch.name} can't send ${row.product.name}`,
          message: reason,
          actionLabel: "See request",
          actionHref: `/transfers?tab=in&request=${row.id}`,
          entityType: "stock_request",
          entityId: row.id,
          eventKey: `stock_request:${row.id}:declined`,
        },
        { branchId: row.toBranch.id },
      ),
    );
    return row;
  }

  /** Tells the asker their request was answered with a transfer. Called after the transfer commits. */
  async notifySent(tenantId: string, stockRequestId: string): Promise<void> {
    await this.safely(async () => {
      const row = await this.prisma.stockRequest.findFirst({
        where: { id: stockRequestId, tenantId, status: StockRequestStatus.sent },
        include: STOCK_REQUEST_INCLUDE,
      });
      if (!row?.transfer) return;
      await this.notifications.notifyUser(
        tenantId,
        row.requestedBy,
        NotificationCategory.transfers,
        {
          title: `${row.fromBranch.name} is sending ${row.product.name} (${row.transfer.transferNumber})`,
          actionLabel: "See transfer",
          actionHref: `/transfers?tab=in&request=${row.id}`,
          entityType: "stock_request",
          entityId: row.id,
          eventKey: `stock_request:${row.id}:sending`,
        },
        { branchId: row.toBranchId },
      );
    });
  }

  private async close(
    user: RequestUser,
    id: string,
    side: { fromBranchId: string } | { toBranchId: string },
    to: StockRequestStatus,
    declineReason: string | null,
  ): Promise<StockRequestView> {
    const tenantId = user.tenantId;
    const branchId = "fromBranchId" in side ? side.fromBranchId : side.toBranchId;
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.stockRequest.findFirst({ where: { id, tenantId, ...side }, select: { id: true } });
      if (!existing) throw new NotFoundException("Stock request not found");
      const changed = await tx.stockRequest.updateMany({
        where: { id, tenantId, ...side, status: StockRequestStatus.open },
        data: { status: to, decidedBy: user.userId, decidedAt: new Date(), declineReason },
      });
      if (changed.count !== 1) {
        throw new ConflictException("That stock request was already answered or cancelled — refresh to see it");
      }
      // N1 review S2: declined or withdrawn, nobody needs to act on it any more.
      await this.notifications.resolveRequestNotices(tenantId, "stock_request", id, tx);
      await this.audit.log(
        {
          tenantId,
          branchId,
          actorUserId: user.userId,
          eventName: to === StockRequestStatus.declined ? "stock_request.declined" : "stock_request.cancelled",
          entityName: "stock_request",
          entityId: id,
          payload: declineReason ? { reason: declineReason } : undefined,
        },
        tx,
      );
      return toView(await tx.stockRequest.findFirstOrThrow({ where: { id, tenantId }, include: STOCK_REQUEST_INCLUDE }));
    });
  }

  /** A notification that fails must not undo the request it is about. */
  private async safely(fn: () => Promise<unknown>): Promise<void> {
    try {
      await fn();
    } catch (error) {
      this.logger.warn(`Stock request notification failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
