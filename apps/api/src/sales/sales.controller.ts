import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  StreamableFile,
} from "@nestjs/common";
import { CounterWork } from "../security/decorators/counter-work.decorator";
import { ApiBody, ApiHeader, ApiOperation, ApiTags } from "@nestjs/swagger";
import { CounterRoute } from "../security/decorators/counter-route.decorator";
import { CurrentUser } from "../security/decorators/current-user.decorator";
import { AccessService } from "../security/access.service";
import { RequirePermission } from "../security/decorators/require-permission.decorator";
import { RequireBranchId } from "../security/decorators/require-branch.decorator";
import {
  AuthenticatedRequest,
  RequestUser,
} from "../security/interfaces/authenticated-request.interface";
import { CheckoutDto } from "./dto/checkout.dto";
import { ResolveCheckoutDto } from "./dto/resolve-checkout.dto";
import { CheckoutResolutionService } from "./checkout-resolution.service";
import { HoldSaleDto } from "./dto/hold-sale.dto";
import { ClearPosPinDto, SetPosPinDto } from "./dto/pharmacist-approval.dto";
import { RefundSaleDto } from "./dto/refund-sale.dto";
import { NeedsLookQueryDto, SalesHistoryQueryDto } from "./dto/sales-history-query.dto";
import { VoidSaleDto } from "./dto/void-sale.dto";
import { SaleVoidApprovalDto } from "./dto/sale-void-approval.dto";
import { SaleVoidService } from "./sale-void.service";
import { ReceiptReprintDto } from "./dto/receipt-reprint.dto";
import { SaleNoteDto } from "./dto/sale-note.dto";
import { SaleActivityService } from "./sale-activity.service";
import { SaleBatchTraceService } from "./sale-batch-trace.service";
import { BatchTraceQueryDto } from "./dto/batch-trace-query.dto";
import { HeldSalesService } from "./held-sales.service";
import { PharmacistApprovalService } from "./pharmacist-approval.service";
import { PosService } from "./pos.service";
import { SaleReadService } from "./sale-read.service";
import { SalesService } from "./sales.service";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

@ApiTags("sales")
@Controller("sales")
export class SalesController {
  constructor(
    private readonly sales: SalesService,
    private readonly pos: PosService,
    private readonly saleRead: SaleReadService,
    private readonly held: HeldSalesService,
    private readonly pharmacistApproval: PharmacistApprovalService,
    private readonly access: AccessService,
    private readonly resolution: CheckoutResolutionService,
    private readonly activity: SaleActivityService,
    private readonly batchTraces: SaleBatchTraceService,
    private readonly voids: SaleVoidService,
  ) {}

  @ApiOperation({ summary: "Sellable products with FEFO batches for the POS screen" })
  @RequirePermission("sales.pos_use")
  @CounterRoute()
  @Get("pos/catalog")
  async posCatalog(@CurrentUser() user: RequestUser, @RequireBranchId() branchId: string) {
    const access = await this.access.resolve(user, branchId);
    return this.pos.catalog(user.tenantId, branchId, {
      canViewCost: access.has("costs.view"),
    });
  }

  @ApiOperation({
    summary:
      "Who can co-sign controlled items with a till PIN: approvers at this branch with a current SLMC registration",
  })
  @RequirePermission("sales.pos_use")
  @CounterRoute()
  @Get("pos/approvers")
  listApprovers(@CurrentUser() user: RequestUser, @RequireBranchId() branchId: string) {
    return this.pharmacistApproval.listApprovers(user.tenantId, branchId);
  }

  @ApiOperation({
    summary:
      "Who can co-sign a line discount over the limit with a till PIN: people with sales.discount_override at this branch",
  })
  @RequirePermission("sales.pos_use")
  @CounterRoute()
  @Get("pos/discount-approvers")
  listDiscountApprovers(@CurrentUser() user: RequestUser, @RequireBranchId() branchId: string) {
    return this.pharmacistApproval.listApprovers(user.tenantId, branchId, "sales.discount_override");
  }

  @ApiOperation({ summary: "Set or rotate your own POS till PIN (pharmacist+)" })
  @RequirePermission("sales.pos_pin_manage")
  @Post("pos/me/pos-pin")
  setPosPin(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Body() dto: SetPosPinDto,
  ) {
    return this.pharmacistApproval.setPosPin(
      user.tenantId,
      user.userId,
      user.branchRoles,
      branchId,
      dto.pin,
      dto.password,
    );
  }

  @ApiOperation({ summary: "Clear your POS till PIN (falls back to login password)" })
  @RequirePermission("sales.pos_pin_manage")
  @HttpCode(HttpStatus.OK)
  @Post("pos/me/pos-pin/clear")
  clearPosPin(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Body() dto: ClearPosPinDto,
  ) {
    return this.pharmacistApproval.clearPosPin(
      user.tenantId,
      user.userId,
      user.branchRoles,
      branchId,
      dto.password,
    );
  }

  @ApiOperation({ summary: "Recent sales at this branch (POS recall / returns lane)" })
  @RequirePermission("sales.pos_use")
  @Get("pos/recent")
  posRecent(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Query("take") take?: string,
    @Query("today") today?: string,
    @Query("days") days?: string,
    @Query("date") date?: string,
  ) {
    return this.saleRead.recent(user.tenantId, branchId, take ? Number(take) : undefined, {
      todayOnly: today === "1" || today === "true",
      days: days ? Number(days) || undefined : undefined,
      date: date || undefined,
    });
  }

  @ApiOperation({ summary: "Look up a posted sale by invoice number" })
  @RequirePermission("sales.pos_use")
  @CounterRoute()
  @Get("pos/by-invoice")
  posByInvoice(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Query("invoiceNo") invoiceNo: string,
  ) {
    return this.saleRead.findByInvoice(user.tenantId, branchId, invoiceNo ?? "");
  }

  @ApiOperation({ summary: "Search invoices for the POS returns lane (invoice no. or customer)" })
  @RequirePermission("sales.pos_use")
  @Get("pos/search-invoices")
  posSearchInvoices(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Query("q") q: string,
    @Query("take") take?: string,
  ) {
    return this.saleRead.searchInvoices(
      user.tenantId,
      branchId,
      q ?? "",
      take ? Number(take) : undefined,
    );
  }

  @ApiOperation({ summary: "List parked carts at this branch" })
  @RequirePermission("sales.pos_use")
  @CounterRoute()
  @Get("holds")
  listHolds(@CurrentUser() user: RequestUser, @RequireBranchId() branchId: string) {
    return this.held.list(user.tenantId, branchId);
  }

  @ApiOperation({ summary: "Peek at a parked cart without consuming it" })
  @RequirePermission("sales.pos_use")
  @Get("holds/:id")
  getHold(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.held.getOne(user.tenantId, branchId, id);
  }

  @ApiOperation({
    summary: "Recall a parked cart — atomically consumes the hold so it can never be recalled twice",
  })
  @RequirePermission("sales.pos_use")
  @HttpCode(HttpStatus.OK)
  @CounterRoute()
  @CounterWork()
  @Post("holds/:id/recall")
  recallHold(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.held.recall(user.tenantId, branchId, id);
  }

  @ApiOperation({ summary: "Park the current cart (no stock is reserved)" })
  @RequirePermission("sales.pos_use")
  @CounterRoute()
  @CounterWork()
  @Post("holds")
  hold(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Body() dto: HoldSaleDto,
  ) {
    return this.held.hold(user.tenantId, branchId, user.userId, dto);
  }

  @RequirePermission("sales.pos_use")
  @Delete("holds/:id")
  discardHold(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.held.discard(user.tenantId, branchId, id);
  }

  @ApiOperation({ summary: "Post sale (checkout) with optional Idempotency-Key header" })
  @ApiHeader({ name: "Idempotency-Key", required: false, description: "Replay-safe checkout for same key" })
  @ApiBody({ type: CheckoutDto })
  @RequirePermission("sales.pos_use")
  @CounterRoute()
  @CounterWork()
  @Post("checkout")
  checkout(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Headers("x-terminal-session") terminalSession: string | undefined,
    @Body() dto: CheckoutDto,
  ) {
    if (terminalSession !== undefined && !UUID.test(terminalSession))
      throw new BadRequestException("x-terminal-session must be a staff session id");
    return this.sales.checkout(
      user.tenantId,
      branchId,
      user.userId,
      user.branchRoles,
      dto,
      idempotencyKey,
      terminalSession ? { user, workSessionId: terminalSession } : undefined,
    );
  }

  @ApiOperation({
    summary:
      "Whether an earlier checkout from this counter landed, for someone other than its seller; never resends it",
  })
  @ApiHeader({ name: "x-terminal-session", required: true, description: "The caller's own open staff session at the counter" })
  @ApiBody({ type: ResolveCheckoutDto })
  @RequirePermission("sales.pos_use")
  @CounterRoute()
  @HttpCode(HttpStatus.OK)
  @CounterWork()
  @Post("checkout/resolve")
  resolveCheckout(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Headers("x-terminal-session") terminalSession: string | undefined,
    @Body() dto: ResolveCheckoutDto,
  ) {
    if (!terminalSession || !UUID.test(terminalSession))
      throw new BadRequestException("x-terminal-session must be a staff session id");
    return this.resolution.resolve(user, branchId, terminalSession, dto);
  }

  @ApiOperation({ summary: "Void a posted sale (stock restored); pharmacist, manager, or owner" })
  @RequirePermission("sales.void")
  @HttpCode(HttpStatus.OK)
  @CounterWork()
  @Post(":id/void")
  voidSale(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: VoidSaleDto,
  ) {
    return this.sales.voidSale(user.tenantId, branchId, user.userId, user.branchRoles, id, dto.reason);
  }

  @ApiOperation({
    summary:
      "Approve voiding a sale at the counter, with a manager's till PIN on the seller's session (the signed void follows)",
  })
  @RequirePermission("sales.pos_use")
  @CounterRoute()
  @HttpCode(HttpStatus.OK)
  @Post(":id/void-approvals")
  approveVoid(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: SaleVoidApprovalDto,
  ) {
    return this.voids.approve(user, branchId, id, dto);
  }

  @ApiOperation({ summary: "Refund a sale (full or partial); creates a completed goods return" })
  @RequirePermission("sales.refund")
  @HttpCode(HttpStatus.OK)
  @CounterWork()
  @Post(":id/refund")
  async refundSale(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: RefundSaleDto,
  ) {
    const access = await this.access.resolve(user, branchId);
    return this.sales.refundSale(user.tenantId, branchId, user.userId, access, id, dto);
  }

  @ApiOperation({ summary: "Recent customer refunds at this branch" })
  @RequirePermission("sales.refund")
  @CounterRoute()
  @Get("refunds")
  listRefunds(@CurrentUser() user: RequestUser, @RequireBranchId() branchId: string) {
    return this.sales.listRefunds(user.tenantId, branchId);
  }

  @ApiOperation({ summary: "People who may approve a refund over the threshold, for the till PIN picker" })
  @RequirePermission("sales.refund")
  @CounterRoute()
  @Get("pos/refund-approvers")
  listRefundApprovers(@CurrentUser() user: RequestUser, @RequireBranchId() branchId: string) {
    return this.pharmacistApproval.listApprovers(user.tenantId, branchId, "returns.approve");
  }

  @ApiOperation({ summary: "People who may approve a void with their till PIN: sales.void at this branch" })
  @RequirePermission("sales.pos_use")
  @CounterRoute()
  @Get("pos/void-approvers")
  listVoidApprovers(@CurrentUser() user: RequestUser, @RequireBranchId() branchId: string) {
    return this.pharmacistApproval.listApprovers(user.tenantId, branchId, "sales.void");
  }

  @ApiOperation({ summary: "Remaining returnable qty per line for a sale" })
  @RequirePermission("sales.pos_use")
  @CounterRoute()
  @Get(":id/returnable")
  getReturnable(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.sales.getSaleReturnable(user.tenantId, branchId, id);
  }

  // The back-office Sales page. No branch header is required: the list covers the branches
  // where the caller holds `sales.view`, narrowed by `branchId`. Declared before `:id` so
  // "history" is never read as a sale id.
  @ApiOperation({
    summary: "Sales history across the branches you can view, paged and filtered on the server",
  })
  @RequirePermission("sales.view")
  @CounterRoute()
  @Get("history")
  history(
    @CurrentUser() user: RequestUser,
    @Req() req: AuthenticatedRequest,
    @Query() query: SalesHistoryQueryDto,
  ) {
    return this.saleRead.history(user, req.branchId, query);
  }

  @ApiOperation({
    summary:
      "The Sales list under these filters and tab as a CSV, newest first; refused past 5,000 sales",
  })
  @RequirePermission("sales.export")
  @Get("history/export")
  async historyExport(
    @CurrentUser() user: RequestUser,
    @Req() req: AuthenticatedRequest,
    @Query() query: SalesHistoryQueryDto,
  ): Promise<StreamableFile> {
    const { csv, count, branchIds } = await this.saleRead.historyExport(user, req.branchId, query);
    await this.activity.recordExport(user, branchIds, count, { ...query });
    return new StreamableFile(Buffer.from(csv, "utf-8"), {
      type: "text/csv; charset=utf-8",
      disposition: 'attachment; filename="sales-export.csv"',
    });
  }

  @ApiOperation({
    summary: "How many sales each Sales tab holds under these filters, and the Needs a look count",
  })
  @RequirePermission("sales.view")
  @Get("history/views")
  historyViews(
    @CurrentUser() user: RequestUser,
    @Req() req: AuthenticatedRequest,
    @Query() query: SalesHistoryQueryDto,
  ) {
    return this.saleRead.historyViews(user, req.branchId, query);
  }

  @ApiOperation({
    summary:
      "The Needs a look tab: refunds to approve, card payments to recover, card money no sale explains and incident notes, oldest first",
  })
  @RequirePermission("sales.view", "returns.approve", "tenant.management")
  @Get("history/needs-look")
  needsLook(
    @CurrentUser() user: RequestUser,
    @Req() req: AuthenticatedRequest,
    @Query() query: NeedsLookQueryDto,
  ) {
    // `branchId=all` reads every branch, as the list's All branches does, so the count matches.
    return this.saleRead.needsLook(user, req.branchId, query.branchId);
  }

  @ApiOperation({
    summary:
      "Where one batch went: sales, branches, units and named customers at every branch you can view",
  })
  @RequirePermission("sales.view")
  @Get("history/batch-trace")
  batchTrace(@CurrentUser() user: RequestUser, @Query() query: BatchTraceQueryDto) {
    return this.batchTraces.trace(user, query.batchNo);
  }

  @ApiOperation({ summary: "Branches and staff the sales history can be filtered by" })
  @RequirePermission("sales.view")
  @Get("history/options")
  historyOptions(@CurrentUser() user: RequestUser) {
    return this.saleRead.historyOptions(user);
  }

  @ApiOperation({ summary: "What happened to one sale, newest first: audit events and notes" })
  @RequirePermission("sales.view")
  @CounterRoute()
  @Get("history/:id/activity")
  historyActivity(@CurrentUser() user: RequestUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.activity.activity(user, id);
  }

  @ApiOperation({ summary: "Add a note to a finished sale; notes are never edited or deleted" })
  @RequirePermission("sales.view")
  @CounterRoute()
  @Post(":id/notes")
  addNote(
    @CurrentUser() user: RequestUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: SaleNoteDto,
  ) {
    return this.activity.addNote(user, id, dto.body);
  }

  @ApiOperation({ summary: "Record that a counter printed a sale's receipt again" })
  @RequirePermission("sales.pos_use")
  @CounterRoute()
  @HttpCode(HttpStatus.OK)
  @Post(":id/receipt-reprints")
  recordReprint(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: ReceiptReprintDto,
  ) {
    return this.activity.recordReprint(user, branchId, id, dto.counterLabel?.trim() || null);
  }

  @ApiOperation({
    summary: "One sale for the back office: items, payments, customer, prescription, refunds",
  })
  @RequirePermission("sales.view")
  @Get("history/:id")
  historyDetail(@CurrentUser() user: RequestUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.saleRead.detail(user, id);
  }

  @RequirePermission("sales.view")
  @Get()
  list(@CurrentUser() user: RequestUser, @RequireBranchId() branchId: string, @Query("mine") mine?: string) {
    return this.sales.listSales(user.tenantId, branchId, 50, mine === "1" ? user.userId : undefined);
  }

  @RequirePermission("sales.view")
  @Get(":id")
  getOne(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.sales.getSale(user.tenantId, branchId, id);
  }
}
