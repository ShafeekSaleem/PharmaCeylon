import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Post,
} from "@nestjs/common";
import { RoleName } from "@prisma/client";
import { CurrentUser } from "../security/decorators/current-user.decorator";
import { RequireBranchId } from "../security/decorators/require-branch.decorator";
import { RequirePermission } from "../security/decorators/require-permission.decorator";
import { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { ConfirmReadinessTaskDto } from "./dto/confirm-readiness-task.dto";
import { ConfirmSalesReviewDto } from "./dto/confirm-sales-review.dto";
import { SalesReviewService } from "./sales-review.service";
import { TeamSetupService } from "./team.service";
import { WorksAloneDto } from "./dto/works-alone.dto";
import { SetupReadinessService } from "./setup-readiness.service";
import { GoLiveService } from "./go-live.service";

@Controller("setup")
@RequirePermission("tenant.management")
export class SetupController {
  constructor(
    private readonly readiness: SetupReadinessService,
    private readonly salesReview: SalesReviewService,
    private readonly team: TeamSetupService,
    private readonly goLiveCheck: GoLiveService,
  ) {}

  /** OB1 D3: the go-live check, read from the system each time. */
  @Get("go-live")
  goLiveReport(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
  ) {
    ensureOwner(user);
    return this.goLiveCheck.report(user, branchId);
  }

  /** OB1 D3: re-checks, then switches the branch live (owner only, audited). */
  @Post("go-live")
  goLive(@CurrentUser() user: RequestUser, @RequireBranchId() branchId: string) {
    ensureOwner(user);
    return this.goLiveCheck.goLive(user, branchId);
  }

  /** OB1 B4: who works at this branch and who is still to accept. */
  @Get("readiness/team")
  getTeam(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
  ) {
    ensureOwner(user);
    return this.team.view(user.tenantId, branchId, user.userId);
  }

  @Post("readiness/team/works-alone")
  worksAlone(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Body() dto: WorksAloneDto,
  ) {
    ensureOwner(user);
    return this.team.setWorksAlone(
      user.tenantId,
      branchId,
      user.userId,
      dto.alone,
    );
  }

  /** OB1 B2: today's selling settings for this branch, as sections to confirm. */
  @Get("readiness/sales-review")
  getSalesReview(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
  ) {
    ensureOwner(user);
    return this.salesReview.get(user.tenantId, branchId);
  }

  @Post("readiness/sales-review/confirm")
  confirmSalesReview(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Body() dto: ConfirmSalesReviewDto,
  ) {
    ensureOwner(user);
    return this.salesReview.confirm(
      user.tenantId,
      branchId,
      user.userId,
      dto.sections,
    );
  }

  @Get("readiness")
  get(@CurrentUser() user: RequestUser, @RequireBranchId() branchId: string) {
    ensureOwner(user);
    return this.readiness.get(user.tenantId, branchId);
  }

  /** OB1 B1: branches still in setup, for the branch picker on Get started. */
  @Get("readiness/branches")
  branches(@CurrentUser() user: RequestUser) {
    ensureOwner(user);
    return this.readiness.branches(user.tenantId);
  }

  @Post("readiness/confirm")
  confirm(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Body() dto: ConfirmReadinessTaskDto,
  ) {
    ensureOwner(user);
    return this.readiness.confirm(
      user.tenantId,
      branchId,
      user.userId,
      dto.task,
    );
  }

  @Post("readiness/complete")
  complete(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
  ) {
    ensureOwner(user);
    return this.readiness.complete(user.tenantId, branchId, user.userId);
  }
}

function ensureOwner(user: RequestUser): void {
  if (!user.branchRoles.some((entry) => entry.role === RoleName.owner)) {
    throw new ForbiddenException(
      "The setup journey is available to workspace owners only",
    );
  }
}
