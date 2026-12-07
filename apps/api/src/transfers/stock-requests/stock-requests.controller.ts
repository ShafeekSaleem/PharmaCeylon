import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from "@nestjs/common";
import { CurrentUser } from "../../security/decorators/current-user.decorator";
import { RequireBranchId } from "../../security/decorators/require-branch.decorator";
import { RequirePermission } from "../../security/decorators/require-permission.decorator";
import { RequestUser } from "../../security/interfaces/authenticated-request.interface";
import {
  CreateStockRequestDto,
  DeclineStockRequestDto,
  ListStockRequestsQueryDto,
} from "../dto/stock-request.dto";
import { StockRequestsService } from "./stock-requests.service";

/**
 * "Request transfer" (UI1 #205 Phase 4). The asking branch is always the caller's current branch
 * (`x-branch-id`); the branch asked answers from its own branch. Sending is a normal transfer
 * created with `stockRequestId` (POST /transfers).
 */
@Controller("stock-requests")
export class StockRequestsController {
  constructor(private readonly requests: StockRequestsService) {}

  @RequirePermission("transfers.view")
  @Get()
  list(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Query() query: ListStockRequestsQueryDto,
  ) {
    return this.requests.list(user.tenantId, branchId, { direction: query.direction, scope: query.scope });
  }

  @RequirePermission("transfers.manage")
  @Post()
  create(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() toBranchId: string,
    @Body() dto: CreateStockRequestDto,
  ) {
    return this.requests.create(user, toBranchId, dto);
  }

  @RequirePermission("transfers.manage")
  @Post(":id/cancel")
  cancel(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() toBranchId: string,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.requests.cancel(user, toBranchId, id);
  }

  @RequirePermission("transfers.manage")
  @Post(":id/decline")
  decline(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() fromBranchId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: DeclineStockRequestDto,
  ) {
    return this.requests.decline(user, fromBranchId, id, dto);
  }
}
