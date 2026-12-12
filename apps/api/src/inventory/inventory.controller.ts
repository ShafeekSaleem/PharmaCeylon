import { ApproveHeldDto, PostHeldDto } from "../security/dto/approve-held.dto";
import { CounterWork } from "../security/decorators/counter-work.decorator";
import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import { RoleName } from "@prisma/client";
import { AccessService } from "../security/access.service";
import { CounterRoute } from "../security/decorators/counter-route.decorator";
import { CurrentUser } from "../security/decorators/current-user.decorator";
import { RequirePermission } from "../security/decorators/require-permission.decorator";
import { RequireBranchId } from "../security/decorators/require-branch.decorator";
import { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { ConfirmBatchExpiryDto } from "./dto/confirm-batch-expiry.dto";
import { QuarantineBatchDto, ReleaseQuarantineDto } from "./dto/quarantine-batch.dto";
import { denied } from "../terminals/terminal-wire";
import { StockAdjustmentDto } from "./dto/stock-adjustment.dto";
import { CorrectHeldAdjustmentDto } from "./dto/correct-held-adjustment.dto";
import { AdjustmentService } from "./adjustment.service";
import {
  InventoryService,
  MOVEMENT_CATEGORY_TYPES,
  type MovementCategory,
  type StockAttention,
  type SummaryPeriod,
} from "./inventory.service";

const ATTENTION = new Set<StockAttention>([
  "expired",
  "near_expiry",
  "quarantined",
  "reserved",
  "expiry_review",
]);

function tristate(value?: string): boolean | undefined {
  return value === "true" ? true : value === "false" ? false : undefined;
}

@Controller("inventory")
export class InventoryController {
  constructor(
    private readonly inventory: InventoryService,
    private readonly adjustments: AdjustmentService,
    private readonly access: AccessService,
  ) {}

  private async canViewCost(user: RequestUser, branchId: string) {
    return (await this.access.resolve(user, branchId)).has("costs.view");
  }

  @RequirePermission("inventory.manage")
  @Post("batches/:id/confirm-expiry")
  confirmExpiry(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) batchId: string,
    @Body() dto: ConfirmBatchExpiryDto,
  ) {
    return this.inventory.confirmBatchExpiry(
      user.tenantId,
      branchId,
      user.userId,
      batchId,
      dto.expiryDate,
    );
  }

  @RequirePermission("inventory.view")
  @Get("batches")
  async batches(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Query("productId") productId?: string,
    @Query("nearExpiryDays") nearExpiryDays?: string,
    @Query("includeZero") includeZero?: string,
    @Query("quarantined") quarantined?: string,
    @Query("expired") expired?: string,
    @Query("needsExpiryReview") needsExpiryReview?: string,
    @Query("controlled") controlled?: string,
    @Query("rangeStatus") rangeStatus?: string,
    @Query("q") q?: string,
  ) {
    return this.inventory.listBatches(
      user.tenantId,
      branchId,
      {
        productId: productId || undefined,
        nearExpiryDays: nearExpiryDays ? Number(nearExpiryDays) : undefined,
        includeZero: includeZero === "false" ? false : true,
        quarantined: tristate(quarantined),
        expired: tristate(expired),
        needsExpiryReview: needsExpiryReview === "true" ? true : undefined,
        controlled:
          controlled === "controlled"
            ? "controlled"
            : controlled === "regular"
              ? "regular"
              : undefined,
        rangeStatus: rangeStatus === "all" ? "all" : "RANGED",
        q: q || undefined,
      },
      { canViewCost: await this.canViewCost(user, branchId) },
    );
  }

  @RequirePermission("inventory.view")
  @Get("batches/expired")
  async expiredBatches(@CurrentUser() user: RequestUser, @RequireBranchId() branchId: string) {
    return this.inventory.listExpiredBatches(user.tenantId, branchId, {
      canViewCost: await this.canViewCost(user, branchId),
    });
  }

  /**
   * The routes the signed counter operations name. Quarantine and release are physical stock work
   * (#173): a browser or any request without a verified signed command is refused.
   */
  @RequirePermission("inventory.quarantine")
  @Post("batches/:id/quarantine")
  quarantine(@Param("id", ParseUUIDPipe) _id: string, @Body() _dto: QuarantineBatchDto): never {
    denied("TERMINAL_REQUIRED");
  }

  @RequirePermission("inventory.release_quarantine")
  @Post("batches/:id/release-quarantine")
  releaseQuarantine(@Param("id", ParseUUIDPipe) _id: string, @Body() _dto: ReleaseQuarantineDto): never {
    denied("TERMINAL_REQUIRED");
  }

  /** Bulk hold of expired sellable units — counter-only (#173); no signed bulk operation yet. */
  @RequirePermission("inventory.manage_bulk")
  @Post("quarantine-expired")
  quarantineExpired(): never {
    denied("TERMINAL_REQUIRED");
  }

  /** Also the desktop counter's Stock page: its lookup and its Needs attention list. */
  @RequirePermission("inventory.view")
  @CounterRoute()
  @Get("stock-by-product")
  stockByProduct(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Query("q") q?: string,
    @Query("status") status?: "all" | "ok" | "low" | "out",
    @Query("skip") skip?: string,
    @Query("take") take?: string,
    @Query("productId") productId?: string,
    @Query("controlled") controlled?: "all" | "controlled" | "regular",
    @Query("prescription") prescription?: string,
    @Query("batchFilter")
    batchFilter?: "all" | "expiring" | "with_batches" | "no_batches",
    @Query("attention") attention?: string,
    @Query("categoryIds") categoryIds?: string,
    @Query("brands") brands?: string,
    @Query("tagIds") tagIds?: string,
    @Query("dosageForms") dosageForms?: string,
    @Query("ledgerOnly") ledgerOnly?: string,
    @Query("rangeStatus") rangeStatus?: string,
    @Query("sort") sort?: string,
    @Query("dir") dir?: string,
  ) {
    const split = (value?: string) =>
      value
        ?.split(",")
        .map((part) => part.trim())
        .filter(Boolean) ?? [];
    return this.inventory.stockByProduct(user.tenantId, branchId, {
      q,
      status: status ?? "all",
      skip: skip ? Number(skip) : undefined,
      take: take ? Number(take) : undefined,
      productId,
      controlled: controlled ?? "all",
      prescription: prescription === "true",
      batchFilter: batchFilter ?? "all",
      attention: ATTENTION.has(attention as StockAttention)
        ? (attention as StockAttention)
        : undefined,
      categoryIds: split(categoryIds),
      brands: split(brands),
      tagIds: split(tagIds),
      dosageForms: split(dosageForms),
      ledgerOnly: ledgerOnly === "1" || ledgerOnly === "true",
      rangeStatus: rangeStatus === "all" ? "all" : "RANGED",
      sort: sort === "onHand" || sort === "available" ? sort : "name",
      dir: dir === "desc" ? "desc" : "asc",
    }, {
      // Same scope as a product's stock detail: branches the user works at too, every branch
      // for an owner, none for a PIN-opened counter login.
      otherBranchIds: otherBranchScope(user),
    });
  }

  /** Also the desktop counter's Stock page: one product's batches, movements and other branches. */
  @RequirePermission("inventory.view")
  @CounterRoute()
  @Get("products/:productId/stock")
  async productStock(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("productId", ParseUUIDPipe) productId: string,
  ) {
    const access = await this.access.resolve(user, branchId);
    return this.inventory.productStock(user.tenantId, branchId, productId, {
      canViewCost: access.has("costs.view"),
      // Other branches' stock is shown only where the user works too; owners see every branch.
      // A PIN-opened counter login gets none here: the counter shows other branches as bands
      // only, from `branch-availability`, so no other branch's quantities reach it.
      accessibleBranchIds: otherBranchScope(user),
    });
  }

  /**
   * The counter's "Other branches": every other active branch of the tenant, as In stock, Low or
   * Out (Ask the pharmacist for a controlled product). No quantities, costs or batches. Its own
   * permission, so a tenant can switch it off per role without touching the web's full detail.
   */
  @RequirePermission("inventory.view_other_branches_availability")
  @CounterRoute()
  @Get("products/:productId/branch-availability")
  branchAvailability(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("productId", ParseUUIDPipe) productId: string,
  ) {
    return this.inventory.otherBranchAvailability(user.tenantId, branchId, productId);
  }

  @RequirePermission("inventory.view")
  @Get("summary")
  async summary(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Query("period") period?: string,
  ) {
    const allowed = new Set<SummaryPeriod>([
      "this_month",
      "last_month",
      "last_7_days",
      "last_30_days",
      "this_quarter",
      "this_year",
    ]);
    const key: SummaryPeriod =
      period && allowed.has(period as SummaryPeriod) ? (period as SummaryPeriod) : "this_month";
    return this.inventory.summary(user.tenantId, branchId, key, {
      canViewCost: await this.canViewCost(user, branchId),
    });
  }

  @RequirePermission("inventory.view")
  @Get("movements")
  movements(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Query("productId") productId?: string,
    @Query("batchId") batchId?: string,
    @Query("category") category?: string,
    @Query("userId") userId?: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("referenceType") referenceType?: string,
    @Query("referenceId") referenceId?: string,
    @Query("skip") skip?: string,
    @Query("take") take?: string,
  ) {
    const cat: MovementCategory =
      category && (category === "all" || category in MOVEMENT_CATEGORY_TYPES)
        ? (category as MovementCategory)
        : "all";
    return this.inventory.listMovements(user.tenantId, branchId, {
      productId: productId || undefined,
      batchId: batchId || undefined,
      category: cat,
      userId: userId || undefined,
      from: from || undefined,
      to: to || undefined,
      referenceType: referenceType || undefined,
      referenceId: referenceId || undefined,
      skip: skip ? Number(skip) : undefined,
      take: take ? Number(take) : undefined,
    });
  }

  @RequirePermission("inventory.view")
  @Get("movement-actors")
  movementActors(@CurrentUser() user: RequestUser, @RequireBranchId() branchId: string) {
    return this.inventory.movementActors(user.tenantId, branchId);
  }

  /**
   * Counter work: posts the adjustment now or not at all. Increases need `inventory.manage`. A
   * write-off needs `inventory.write_off` (over the tenant's threshold, only if they may also
   * approve their own requests); any other write-off is refused with 409
   * WRITE_OFF_APPROVAL_REQUIRED, and nothing is held — send it to `adjustment-requests`. A resend
   * with the same `Idempotency-Key` returns the first result and moves nothing.
   */
  @RequirePermission("inventory.manage", "inventory.write_off")
  @CounterWork()
  @Post("adjustments")
  async adjustment(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Body() dto: StockAdjustmentDto,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
  ) {
    // Refused at a live branch inside postDirect, in the posting transaction.
    return this.adjustments.postDirect(user, branchId, dto, idempotencyKey);
  }

  /** Remote: records a write-off for approval (`{ held: true }`). Moves no stock. A resend with
   * the same `Idempotency-Key` returns the first request's held adjustment. */
  @RequirePermission("inventory.manage", "inventory.write_off")
  @Post("adjustment-requests")
  requestAdjustment(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Body() dto: StockAdjustmentDto,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
  ) {
    return this.adjustments.request(user, branchId, dto, idempotencyKey);
  }

  @RequirePermission("inventory.view")
  @Get("held-adjustments")
  async heldAdjustments(@CurrentUser() user: RequestUser, @RequireBranchId() branchId: string) {
    const access = await this.access.resolve(user, branchId);
    return this.adjustments.listHeld(user.tenantId, branchId, access.has("costs.view"));
  }

  @RequirePermission("inventory.write_off")
  @Post("held-adjustments/:id/accept")
  async acceptHeldAdjustment(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: ApproveHeldDto,
  ) {
    return this.adjustments.accept(user, branchId, id, dto);
  }

  /** Remote: an approver corrects quantity, kind, "from quarantine" or the note before deciding.
   * Material changes need a fresh approval; a note alone keeps it. Moves no stock. */
  @RequirePermission("inventory.write_off")
  @Patch("held-adjustments/:id")
  async correctHeldAdjustment(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: CorrectHeldAdjustmentDto,
  ) {
    return this.adjustments.correct(user, branchId, id, dto);
  }

  @RequirePermission("inventory.write_off")
  @CounterWork()
  @Post("held-adjustments/:id/post")
  async postHeldAdjustment(@CurrentUser() user: RequestUser, @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string, @Body() dto: PostHeldDto) {
    return this.adjustments.post(user, branchId, id, dto);
  }

  @RequirePermission("inventory.write_off")
  @Post("held-adjustments/:id/reject")
  async rejectHeldAdjustment(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: { reason?: string },
  ) {
    const access = await this.access.resolve(user, branchId);
    return this.adjustments.reject(user.tenantId, branchId, access, id, body?.reason ?? "");
  }

  /** The write-off limit, so the form can say before posting that it will wait for approval. */
  @RequirePermission("inventory.view")
  @CounterRoute()
  @Get("write-offs/policy")
  async writeOffPolicy(@CurrentUser() user: RequestUser) {
    return this.adjustments.writeOffPolicy(user.tenantId);
  }

  /** What was written off this month, by what happened. */
  @RequirePermission("inventory.view")
  @Get("write-offs/summary")
  async writeOffSummary(@CurrentUser() user: RequestUser, @RequireBranchId() branchId: string) {
    const access = await this.access.resolve(user, branchId);
    return this.adjustments.writeOffSummary(user.tenantId, branchId, access.has("costs.view"));
  }
}

/** Other branches whose stock a user may see: owners every branch, a counter login none. */
function otherBranchScope(user: RequestUser): string[] | "all" {
  if (user.counter) return [];
  if (user.branchRoles.some((entry) => entry.role === RoleName.owner)) return "all";
  return [...new Set(user.branchRoles.map((entry) => entry.branchId))];
}
