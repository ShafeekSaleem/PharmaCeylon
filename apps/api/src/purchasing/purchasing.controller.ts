import { ApproveHeldDto, PostHeldDto } from "../security/dto/approve-held.dto";
import { CounterWork } from "../security/decorators/counter-work.decorator";
import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import { AccessService } from "../security/access.service";
import { CurrentUser } from "../security/decorators/current-user.decorator";
import { RequirePermission } from "../security/decorators/require-permission.decorator";
import { RequireBranchId } from "../security/decorators/require-branch.decorator";
import { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { RejectReasonDto, rejectReason } from "../common/reject-reason.dto";
import { ApprovePurchaseOrderDto } from "./dto/approve-purchase-order.dto";
import { ResubmitPurchaseOrderDto, SendBackPurchaseOrderDto } from "./dto/send-back-purchase-order.dto";
import { CreatePurchaseOrderDto } from "./dto/create-purchase-order.dto";
import { ReceiveGoodsDto } from "./dto/receive-goods.dto";
import { UpdatePurchaseOrderDto } from "./dto/update-purchase-order.dto";
import { HeldDeliveryService } from "./held-delivery.service";
import { NotificationCategory, NotificationSeverity } from "@prisma/client";
import { NotificationsService } from "../notifications/notifications.service";
import {
  AcceptHeldDeliveryDto,
  PrepareHeldDeliveryDto,
  HoldDeliveryDto,
  RejectHeldDeliveryDto,
} from "./dto/held-delivery.dto";
import {
  CancelPreparedReceiptDto,
  CreatePreparedReceiptDto,
  UpdatePreparedReceiptDto,
} from "./dto/prepared-receipt.dto";
import { PreparedReceiptService } from "./prepared-receipt.service";
import { PurchasingService } from "./purchasing.service";

@Controller("purchasing")
export class PurchasingController {
  constructor(
    private readonly purchasing: PurchasingService,
    private readonly access: AccessService,
    private readonly heldDeliveries: HeldDeliveryService,
    private readonly notifications: NotificationsService,
    private readonly preparedReceipts: PreparedReceiptService,
  ) {}

  /**
   * An order is a promise to pay a price, so raising or changing one takes `costs.view` as well
   * as `purchasing.manage`. Ordering with every figure blanked out would mean committing the
   * pharmacy's money without being allowed to see how much of it.
   */
  private async assertMayPrice(user: RequestUser, branchId: string) {
    const access = await this.access.resolve(user, branchId);
    if (!access.has("costs.view")) {
      throw new ForbiddenException(
        "Raising a purchase order needs permission to see costs — an order sets what the pharmacy agrees to pay.",
      );
    }
  }

  @RequirePermission("purchasing.view")
  @Get("purchase-orders")
  async list(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
  ) {
    const access = await this.access.resolve(user, branchId);
    return this.purchasing.listPurchaseOrders(user.tenantId, branchId, {
      canViewCost: access.has("costs.view"),
    });
  }

  @RequirePermission("purchasing.view")
  @Get("deliveries")
  async deliveries(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Query("supplierId") supplierId?: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("q") q?: string,
  ) {
    const access = await this.access.resolve(user, branchId);
    return this.purchasing.listGoodsReceipts(user.tenantId, branchId, {
      supplierId,
      from,
      to,
      q,
      canViewCost: access.has("costs.view"),
    });
  }

  // Prefill for order lines. Seeing what a line will cost is `costs.view`; changing
  // what the pharmacy has agreed to pay is `suppliers.manage_prices`, on the supplier itself.
  @RequirePermission("costs.view")
  @Get("supplier-prices")
  supplierPrices(
    @CurrentUser() user: RequestUser,
    @Query("supplierId", ParseUUIDPipe) supplierId: string,
  ) {
    return this.purchasing.supplierPriceMap(user.tenantId, supplierId);
  }

  // The receiving form asks this as a batch number is typed, so it is gated on receiving or on
  // plain inventory read access — it says nothing a batch list would not.
  @RequirePermission("purchasing.receive", "inventory.view")
  @Get("batch-lookup")
  async batchLookup(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Query("productId", ParseUUIDPipe) productId: string,
    @Query("batchNo") batchNo: string,
  ) {
    const access = await this.access.resolve(user, branchId);
    return this.purchasing.lookupBatch(user.tenantId, branchId, productId, batchNo ?? "", {
      canViewCost: access.has("costs.view"),
    });
  }

  @RequirePermission("purchasing.manage")
  @Get("reorder-suggestions")
  async reorderSuggestions(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Query("supplierId", new ParseUUIDPipe({ optional: true })) supplierId?: string,
  ) {
    const access = await this.access.resolve(user, branchId);
    return this.purchasing.reorderSuggestions(user.tenantId, branchId, {
      canViewCost: access.has("costs.view"),
      supplierId: supplierId ?? null,
    });
  }

  /** Phone Work phase 3: who a new order can go to, last used first on the phone. */
  @RequirePermission("purchasing.manage")
  @Get("supplier-picks")
  supplierPicks(@CurrentUser() user: RequestUser, @RequireBranchId() branchId: string) {
    return this.purchasing.supplierPicks(user.tenantId, branchId);
  }

  @RequirePermission("purchasing.view")
  @Get("purchase-orders/:id")
  async getOne(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    const access = await this.access.resolve(user, branchId);
    const canViewCost = access.has("costs.view");
    const po = await this.purchasing.getPurchaseOrder(user.tenantId, branchId, id, {
      canViewCost,
      insights: true,
    });
    const heldDeliveries = await this.heldDeliveries.list(user.tenantId, branchId, {
      purchaseOrderId: id,
      canViewCost,
    });
    const preparedReceipts = (await this.preparedReceipts.list(user.tenantId, branchId, {
      purchaseOrderId: id,
      canViewCost,
    })).map((row) => ({ ...row, selfApprovalBlocked: !access.canSelfApprove && row.preparedBy.id === user.userId }));
    // The same rule `assertMayApprove` enforces, said up front so the page can disable Approve
    // with the reason on it instead of letting someone click and read a refusal.
    return {
      ...po,
      heldDeliveries,
      preparedReceipts,
      selfApprovalBlocked: !access.canSelfApprove && po.createdBy === user.userId,
    };
  }

  @RequirePermission("purchasing.manage")
  @Post("purchase-orders")
  async create(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Body() dto: CreatePurchaseOrderDto,
  ) {
    await this.assertMayPrice(user, branchId);
    return this.purchasing.createPurchaseOrder(user.tenantId, branchId, user.userId, dto);
  }

  @RequirePermission("purchasing.manage")
  @Post("purchase-orders/:id/issue")
  issue(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.purchasing.issuePurchaseOrder(user.tenantId, branchId, user.userId, id);
  }

  @RequirePermission("purchasing.approve")
  @Post("purchase-orders/:id/approve")
  async approve(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: ApprovePurchaseOrderDto = {},
  ) {
    const access = await this.access.resolve(user, branchId);
    const po = await this.purchasing.approvePurchaseOrder(user.tenantId, branchId, access, id, {
      expectedUpdatedAt: dto?.expectedUpdatedAt,
    });
    await this.tellRaiser(user, branchId, po, true);
    return po;
  }

  /** The person who raised an order hears the decision, unless they made it themselves. */
  private async tellRaiser(
    user: RequestUser,
    branchId: string,
    po: { id: string; poNumber: string; createdBy: string },
    approved: boolean,
    reason: string | null = null,
  ) {
    if (po.createdBy === user.userId) return;
    await this.notifications.notifyUser(
      user.tenantId,
      po.createdBy,
      NotificationCategory.purchasing,
      {
        severity: approved ? NotificationSeverity.info : NotificationSeverity.warning,
        title: `Order ${approved ? "approved" : "rejected"} · ${po.poNumber}`,
        message: approved
          ? "It has been issued to the supplier."
          : reason
            ? `It was cancelled instead of being issued. Reason: ${reason}`
            : "It was cancelled instead of being issued.",
        actionLabel: "Open the order",
        actionHref: `/purchasing?po=${po.id}`,
        entityType: "purchase_order",
        entityId: po.id,
      },
      { branchId },
    );
  }

  @RequirePermission("purchasing.approve")
  @Post("purchase-orders/:id/reject")
  async reject(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: RejectReasonDto = {},
  ) {
    const reason = rejectReason(dto);
    const po = await this.purchasing.rejectPurchaseOrder(
      user.tenantId,
      branchId,
      user.userId,
      id,
      reason,
    );
    await this.tellRaiser(user, branchId, po, false, reason);
    return po;
  }

  /**
   * Phone Phase 2 "Send back with a question": back to draft for whoever raised it, with the
   * question kept on the order. Same permission and self-approval rule as approving. The
   * notification says only that it came back; the question is read on the order itself.
   */
  @RequirePermission("purchasing.approve")
  @Post("purchase-orders/:id/send-back")
  async sendBack(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: SendBackPurchaseOrderDto,
  ) {
    const access = await this.access.resolve(user, branchId);
    const po = await this.purchasing.sendBackPurchaseOrder(user.tenantId, branchId, access, id, {
      question: dto.question,
      expectedUpdatedAt: dto.expectedUpdatedAt,
    });
    if (po.createdBy !== user.userId) {
      await this.notifications.notifyUser(
        user.tenantId,
        po.createdBy,
        NotificationCategory.purchasing,
        {
          severity: NotificationSeverity.warning,
          title: `Order sent back · ${po.poNumber}`,
          message:
            "There is a question about it. Open the order to read it, then send it for approval again.",
          actionLabel: "Open the order",
          actionHref: `/purchasing?po=${po.id}`,
          entityType: "purchase_order",
          entityId: po.id,
        },
        { branchId },
      );
    }
    return po;
  }

  /** Answer a send back's question and send the order for approval again. */
  @RequirePermission("purchasing.manage")
  @Post("purchase-orders/:id/resubmit")
  resubmit(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: ResubmitPurchaseOrderDto = {},
  ) {
    return this.purchasing.resubmitPurchaseOrder(user.tenantId, branchId, user.userId, id, {
      answer: dto?.answer ?? null,
    });
  }

  @RequirePermission("purchasing.approve")
  @Post("purchase-orders/:id/short-close")
  shortClose(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.purchasing.shortClosePurchaseOrder(user.tenantId, branchId, user.userId, id);
  }

  @RequirePermission("purchasing.manage")
  @Patch("purchase-orders/:id")
  async update(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: UpdatePurchaseOrderDto,
  ) {
    await this.assertMayPrice(user, branchId);
    return this.purchasing.updatePurchaseOrder(user.tenantId, branchId, user.userId, id, dto);
  }

  /**
   * The receiver hit a refusal only an approver can lift — an over-delivery or a dearer price —
   * and sends the delivery they typed to the people who can, at this branch. It waits, untouched
   * by stock or the ledger, until one of them accepts or rejects it.
   */
  @RequirePermission("purchasing.receive")
  @Post("purchase-orders/:id/hold-delivery")
  holdDelivery(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: HoldDeliveryDto,
  ) {
    return this.heldDeliveries.hold(user.tenantId, branchId, user.userId, id, dto);
  }

  @RequirePermission("purchasing.view")
  @Get("held-deliveries")
  async listHeldDeliveries(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Query("status") status?: string,
  ) {
    const access = await this.access.resolve(user, branchId);
    const allowed = ["awaiting_approval", "approved", "accepted", "rejected"] as const;
    return this.heldDeliveries.list(user.tenantId, branchId, {
      status: allowed.find((value) => value === status),
      canViewCost: access.has("costs.view"),
    });
  }

  @RequirePermission("purchasing.approve")
  @Post("held-deliveries/:id/accept")
  async acceptHeldDelivery(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: AcceptHeldDeliveryDto,
  ) {
    return this.heldDeliveries.accept(user, branchId, id, dto);
  }

  @RequirePermission("purchasing.approve")
  @Patch("held-deliveries/:id")
  async prepareHeldDelivery(@CurrentUser() user: RequestUser, @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string, @Body() dto: PrepareHeldDeliveryDto) {
    return this.heldDeliveries.prepare(user, branchId, id, dto);
  }

  @RequirePermission("purchasing.receive")
  @CounterWork()
  @Post("held-deliveries/:id/post")
  async postHeldDelivery(@CurrentUser() user: RequestUser, @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string, @Body() dto: PostHeldDto) {
    return this.heldDeliveries.post(user, branchId, id, dto);
  }

  @RequirePermission("purchasing.approve")
  @Post("held-deliveries/:id/reject")
  async rejectHeldDelivery(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: RejectHeldDeliveryDto,
  ) {
    const access = await this.access.resolve(user, branchId);
    return this.heldDeliveries.reject(user.tenantId, branchId, user.userId, access, id, dto);
  }

  /**
   * A delivery prepared remotely, from the supplier's note, for the counter to receive later.
   * Preparing, changing and approving it never touch stock or the supplier ledger; posting is
   * the physical step and happens at the branch.
   */
  @RequirePermission("purchasing.view")
  @Get("prepared-receipts")
  async listPreparedReceipts(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Query("status") status?: string,
  ) {
    const access = await this.access.resolve(user, branchId);
    const allowed = ["draft", "approved", "posted", "cancelled"] as const;
    return (await this.preparedReceipts.list(user.tenantId, branchId, {
      status: allowed.find((value) => value === status),
      canViewCost: access.has("costs.view"),
    })).map((row) => ({ ...row, selfApprovalBlocked: !access.canSelfApprove && row.preparedBy.id === user.userId }));
  }

  @RequirePermission("purchasing.manage")
  @Post("purchase-orders/:id/prepared-receipts")
  prepareReceipt(@CurrentUser() user: RequestUser, @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string, @Body() dto: CreatePreparedReceiptDto) {
    return this.preparedReceipts.create(user, branchId, id, dto);
  }

  @RequirePermission("purchasing.manage")
  @Patch("prepared-receipts/:id")
  updatePreparedReceipt(@CurrentUser() user: RequestUser, @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string, @Body() dto: UpdatePreparedReceiptDto) {
    return this.preparedReceipts.update(user, branchId, id, dto);
  }

  @RequirePermission("purchasing.approve")
  @Post("prepared-receipts/:id/approve")
  approvePreparedReceipt(@CurrentUser() user: RequestUser, @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string, @Body() dto: ApproveHeldDto) {
    return this.preparedReceipts.approve(user, branchId, id, dto);
  }

  @RequirePermission("purchasing.receive")
  @CounterWork()
  @Post("prepared-receipts/:id/post")
  postPreparedReceipt(@CurrentUser() user: RequestUser, @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string, @Body() dto: PostHeldDto) {
    return this.preparedReceipts.post(user, branchId, id, dto);
  }

  @RequirePermission("purchasing.manage", "purchasing.approve")
  @Post("prepared-receipts/:id/cancel")
  cancelPreparedReceipt(@CurrentUser() user: RequestUser, @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string, @Body() dto: CancelPreparedReceiptDto) {
    return this.preparedReceipts.cancel(user, branchId, id, dto);
  }

  // Receiving is its own permission: a storekeeper books deliveries in without being able to
  // raise or price an order. Everyone who could receive before was granted it by the migration.
  @RequirePermission("purchasing.receive")
  @CounterWork()
  @Post("purchase-orders/receive")
  async receive(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body() dto: ReceiveGoodsDto,
  ) {
    const access = await this.access.resolve(user, branchId);
    return this.purchasing.receiveGoods(
      user.tenantId,
      branchId,
      user.userId,
      access,
      dto,
      idempotencyKey,
    );
  }

  @RequirePermission("purchasing.approve")
  @Patch("purchase-orders/:id/cancel")
  cancel(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.purchasing.cancelPurchaseOrder(user.tenantId, branchId, user.userId, id);
  }
}
