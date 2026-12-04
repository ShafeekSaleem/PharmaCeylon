import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { CurrentUser } from "../security/decorators/current-user.decorator";
import { RequireBranchId } from "../security/decorators/require-branch.decorator";
import { RequirePermission } from "../security/decorators/require-permission.decorator";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import {
  ListCollectedMoneyQueryDto,
  ListIncidentNotesQueryDto,
  ListPaymentRecoveryQueryDto,
  ResolveCollectedMoneyDto,
  ReviewIncidentNoteDto,
} from "./dto/sales-queues-query.dto";
import { SalesQueuesService } from "./sales-queues.service";
import { SalesRecoveryResolutionService } from "./sales-recovery-resolution.service";

/**
 * Back-office read queues for offline incidents, card payment recovery and collected-not-sold money
 * (W4 #66 Phase D). Registered before `SalesController` so paths are not captured as sale ids.
 */
@ApiTags("sales")
@Controller("sales")
export class SalesQueuesController {
  constructor(
    private readonly queues: SalesQueuesService,
    private readonly resolutions: SalesRecoveryResolutionService,
  ) {}

  @ApiOperation({ summary: "Sale incident notes awaiting review at this branch" })
  @RequirePermission("tenant.management")
  @Get("incident-notes")
  incidentNotes(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Query() query: ListIncidentNotesQueryDto,
  ) {
    return this.queues.incidentNotes(user, branchId, query);
  }

  @ApiOperation({
    summary: "One incident note when it would appear on the open or held recovery tab",
  })
  @RequirePermission("tenant.management")
  @Get("incident-notes/:recordId")
  incidentNoteByRecordId(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("recordId", ParseUUIDPipe) recordId: string,
  ) {
    return this.queues.incidentNoteByRecordId(user, branchId, recordId);
  }

  @ApiOperation({ summary: "Held card payment recovery items at this branch" })
  @RequirePermission("tenant.management")
  @Get("payment-recovery")
  paymentRecovery(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Query() query: ListPaymentRecoveryQueryDto,
  ) {
    return this.queues.paymentRecovery(user, branchId, query);
  }

  @ApiOperation({
    summary: "One payment recovery attempt when it would appear in the branch queue",
  })
  @RequirePermission("tenant.management")
  @Get("payment-recovery/:attemptId")
  paymentRecoveryByAttemptId(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("attemptId", ParseUUIDPipe) attemptId: string,
  ) {
    return this.queues.paymentRecoveryByAttemptId(user, branchId, attemptId);
  }

  @ApiOperation({ summary: "Collected card money not tied to a completed sale (unresolved)" })
  @RequirePermission("tenant.management")
  @Get("collected-money")
  collectedMoney(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Query() query: ListCollectedMoneyQueryDto,
  ) {
    return this.queues.collectedMoney(user, branchId, query);
  }

  @ApiOperation({ summary: "One collected-not-sold payment row at this branch" })
  @RequirePermission("tenant.management")
  @Get("collected-money/:paymentId")
  collectedMoneyByPaymentId(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("paymentId", ParseUUIDPipe) paymentId: string,
  ) {
    return this.queues.collectedMoneyByPaymentId(user, branchId, paymentId);
  }

  @ApiOperation({
    summary: "Mark an accepted incident note reviewed (records the review; changes no sale, stock or cash)",
  })
  @RequirePermission("tenant.management")
  @Post("incident-notes/:recordId/review")
  reviewIncidentNote(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("recordId", ParseUUIDPipe) recordId: string,
    @Body() body: ReviewIncidentNoteDto,
  ) {
    return this.resolutions.reviewIncidentNote(user, branchId, recordId, body.note);
  }

  @ApiOperation({
    summary: "Resolve collected card money: refunded on the card machine, or applied to a sale (records it; moves no money)",
  })
  @RequirePermission("tenant.management")
  @Post("collected-money/:paymentId/resolve")
  resolveCollectedMoney(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("paymentId", ParseUUIDPipe) paymentId: string,
    @Body() body: ResolveCollectedMoneyDto,
  ) {
    return this.resolutions.resolveCollectedMoney(user, branchId, paymentId, body);
  }
}
