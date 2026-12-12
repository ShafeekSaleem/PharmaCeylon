import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post } from "@nestjs/common";
import { CounterWork } from "../security/decorators/counter-work.decorator";
import { NotificationCategory, NotificationSeverity } from "@prisma/client";
import { RejectReasonDto, rejectReason } from "../common/reject-reason.dto";
import { NotificationsService } from "../notifications/notifications.service";
import { AccessService } from "../security/access.service";
import { CurrentUser } from "../security/decorators/current-user.decorator";
import { RequirePermission } from "../security/decorators/require-permission.decorator";
import { RequireBranchId } from "../security/decorators/require-branch.decorator";
import { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { ApproveTransferDto, DispatchTransferDto } from "./dto/approve-transfer.dto";
import { CreateTransferDto } from "./dto/create-transfer.dto";
import { ReceiveTransferDto } from "./dto/receive-transfer.dto";
import { CloseShortTransferDto } from "./dto/close-short-transfer.dto";
import { StockRequestsService } from "./stock-requests/stock-requests.service";
import { TransfersService } from "./transfers.service";

@Controller("transfers")
export class TransfersController {
  constructor(
    private readonly transfers: TransfersService,
    private readonly access: AccessService,
    private readonly stockRequests: StockRequestsService,
    private readonly notifications: NotificationsService,
  ) {}

  @RequirePermission("transfers.view")
  @Get()
  list(@CurrentUser() user: RequestUser, @RequireBranchId() branchId: string) {
    return this.transfers.list(user.tenantId, branchId);
  }

  @RequirePermission("transfers.view")
  @Get(":id")
  getOne(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.transfers.getOne(user.tenantId, branchId, id);
  }

  @RequirePermission("transfers.manage")
  @Post()
  async create(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() fromBranchId: string,
    @Body() dto: CreateTransferDto,
  ) {
    const access = await this.access.resolve(user, fromBranchId);
    const created = await this.transfers.create(user, fromBranchId, access, dto);
    // Sent on another branch's request: tell the person who asked.
    if (dto.stockRequestId) await this.stockRequests.notifySent(user.tenantId, dto.stockRequestId);
    return created;
  }

  /** Exact approval at the source branch; reserves stock, never moves it (D10). */
  @RequirePermission("transfers.approve")
  @Post(":id/approve")
  approve(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() fromBranchId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: ApproveTransferDto,
  ) {
    return this.transfers.approve(user, fromBranchId, id, dto);
  }

  @RequirePermission("transfers.approve")
  @Post(":id/reject")
  async reject(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() fromBranchId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: RejectReasonDto = {},
  ) {
    const reason = rejectReason(dto);
    const transfer = await this.transfers.reject(
      user.tenantId,
      fromBranchId,
      user.userId,
      id,
      reason,
    );
    // M2 #398 Phase 3: the person who asked hears the decision, unless they made it themselves.
    const asked = await this.transfers.requesterOf(user.tenantId, id);
    if (asked && asked.requestedBy !== user.userId) {
      await this.notifications.notifyUser(
        user.tenantId,
        asked.requestedBy,
        NotificationCategory.transfers,
        {
          severity: NotificationSeverity.warning,
          title: `Transfer rejected · ${asked.transferNumber}`,
          message: reason
            ? `It will not be sent. Reason: ${reason}`
            : "It will not be sent.",
          actionLabel: "Open the transfer",
          actionHref: `/transfers?transfer=${asked.id}`,
          entityType: "transfer",
          entityId: asked.id,
        },
        { branchId: asked.toBranchId },
      );
    }
    return transfer;
  }

  @RequirePermission("transfers.manage")
  @Post(":id/cancel")
  async cancel(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() fromBranchId: string,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    const access = await this.access.resolve(user, fromBranchId);
    return this.transfers.cancel(user.tenantId, fromBranchId, access, id);
  }

  /** Physical dispatch at the source, pinned to the displayed approval. */
  @RequirePermission("transfers.manage")
  @CounterWork()
  @Post(":id/ship")
  ship(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() fromBranchId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: DispatchTransferDto,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
  ) {
    return this.transfers.ship(user, fromBranchId, id, dto ?? {}, idempotencyKey);
  }

  @RequirePermission("transfers.manage")
  @CounterWork()
  @Post(":id/receive")
  receive(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() toBranchId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: ReceiveTransferDto,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
  ) {
    return this.transfers.receive(user, toBranchId, id, dto ?? {}, idempotencyKey);
  }

  /**
   * P6 #52 decision 2: a manager at either branch closes what is still on the way, with a
   * reason. Web only. "never_left_source" is the sending branch's to say.
   */
  @RequirePermission("transfers.approve")
  @Post(":id/close-short")
  closeShort(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: CloseShortTransferDto,
  ) {
    return this.transfers.closeShort(user, branchId, id, dto);
  }
}
