import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from "@nestjs/common";
import { CounterWork } from "../security/decorators/counter-work.decorator";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { CounterRoute } from "../security/decorators/counter-route.decorator";
import { CurrentUser } from "../security/decorators/current-user.decorator";
import { RequireBranchId } from "../security/decorators/require-branch.decorator";
import { RequirePermission } from "../security/decorators/require-permission.decorator";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import {
  ApproveSaleRefundDto,
  ExecuteSaleRefundDto,
  ListSaleRefundRequestsQueryDto,
  PrepareSaleRefundDto,
} from "./dto/refund-request.dto";
import { RefundRequestsService } from "./refund-requests.service";
import { RejectReasonDto, rejectReason } from "../common/reject-reason.dto";

/**
 * Remote refund preparation and authorization (D10); execution is the counter's. Registered
 * before `SalesController`, so `/sales/refund-requests` is never read as a sale id.
 */
@ApiTags("sales")
@Controller("sales")
export class RefundRequestsController {
  constructor(private readonly refunds: RefundRequestsService) {}

  @ApiOperation({
    summary: "Refunds prepared at this branch (filter by sale or status)",
  })
  @RequirePermission("sales.refund")
  @CounterRoute()
  @Get("refund-requests")
  list(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Query() query: ListSaleRefundRequestsQueryDto,
  ) {
    return this.refunds.list(user.tenantId, branchId, query);
  }

  @ApiOperation({
    summary: "One prepared refund, with its approval evidence and status",
  })
  @RequirePermission("sales.refund", "returns.approve")
  @Get("refund-requests/:id")
  getOne(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.refunds.getOne(user.tenantId, branchId, id);
  }

  @ApiOperation({
    summary:
      "Prepare a refund from a sale; it waits at the counter (no stock or money moves)",
  })
  @RequirePermission("sales.refund")
  @CounterRoute()
  @Post(":id/refund-requests")
  prepare(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) saleId: string,
    @Body() dto: PrepareSaleRefundDto,
  ) {
    return this.refunds.prepare(user, branchId, saleId, dto);
  }

  @ApiOperation({
    summary:
      "Approve the exact prepared refund (over the tenant threshold), as yourself or with an approver's co-sign on your counter session",
  })
  // Someone refunding at the counter reaches this with `sales.refund` to send an approver's
  // co-sign; the service then needs `returns.approve` from whoever approves, read live.
  @RequirePermission("returns.approve", "sales.refund")
  @CounterRoute()
  @HttpCode(HttpStatus.OK)
  @Post("refund-requests/:id/approve")
  approve(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: ApproveSaleRefundDto,
  ) {
    return this.refunds.approve(user, branchId, id, dto);
  }

  @ApiOperation({
    summary:
      "Cancel (requester) or decline (approver) a prepared refund that has not been executed",
  })
  // An approver with only `returns.approve` declines from Pending approvals (#157); the service
  // reads the permission live and still lets only the requester cancel with `sales.refund`.
  @RequirePermission("sales.refund", "returns.approve")
  @HttpCode(HttpStatus.OK)
  @Post("refund-requests/:id/cancel")
  cancel(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: RejectReasonDto = {},
  ) {
    return this.refunds.cancel(user, branchId, id, rejectReason(dto));
  }

  @ApiOperation({
    summary:
      "Execute a prepared refund at the counter: stock back and money out, once",
  })
  @RequirePermission("sales.refund")
  @HttpCode(HttpStatus.OK)
  @CounterWork()
  @Post("refund-requests/:id/execute")
  execute(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: ExecuteSaleRefundDto,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
  ) {
    return this.refunds.execute(user, branchId, id, dto ?? {}, idempotencyKey);
  }
}
