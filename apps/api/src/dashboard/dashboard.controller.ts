import { BadRequestException, ForbiddenException, Body, Controller, Delete, Get, Param, Put, Query } from "@nestjs/common";
import { CounterRoute } from "../security/decorators/counter-route.decorator";
import { RequireBranchId } from "../security/decorators/require-branch.decorator";
import { RequirePermission } from "../security/decorators/require-permission.decorator";
import { DailyWorkAssignmentService } from "./daily-work-assignment.service";
import { assertDailyWorkBranchesScopeEligible, branchIncludedInOverview } from "./daily-work-branches-scope";
import { DailyWorkService } from "./daily-work.service";
import { overviewFiltersActive } from "./daily-work-filter";
import {
  DailyWorkPriorityDto,
  DailyWorkSnoozeDto,
} from "./dto/daily-work-assignment.dto";
import { DashboardMetricsService } from "./dashboard-metrics.service";
import { DailyWorkQueryDto } from "./dto/daily-work-query.dto";
import { CurrentUser } from "../security/decorators/current-user.decorator";
import { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { DashboardLayoutService } from "./dashboard-layout.service";
import { SaveDashboardLayoutDto } from "./dto/save-dashboard-layout.dto";

/** Per-user dashboard-canvas layout persistence. No `@RequirePermission` here
 * on purpose — every Phase A widget body reads from the caller's own
 * already-permission-scoped `useDashboardData()` payload, so there's no new
 * data boundary to enforce: a saved layout can at most reorder/resize/omit
 * widgets the user already had legitimate access to. */
/**
 * Daily work assignment/priority PUT routes and `GET .../assignees` self-enforce access in
 * {@link DailyWorkAssignmentService} (owner/manager + `tenant.management` on the branch) — no
 * `@RequirePermission` on those handlers, matching `GET /dashboard/work`.
 */
@Controller("dashboard")
export class DashboardController {
  constructor(
    private readonly layouts: DashboardLayoutService,
    private readonly work: DailyWorkService,
    private readonly workAssignment: DailyWorkAssignmentService,
    private readonly metrics: DashboardMetricsService,
  ) {}

  // Work sources enforce their own effective permission checks in the service.
  @Get("work")
  getWork(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Query() query: DailyWorkQueryDto,
  ) {
    if (query.scope === "branches") {
      return this.work.getBranchesScope(user, branchId, query);
    }
    if (overviewFiltersActive(query)) {
      throw new BadRequestException(
        "modules, stages and urgencies are overview filters: send them with scope=branches.",
      );
    }
    return this.work.get(user, branchId, query);
  }

  /** Phone Work list: what was finished at the branch today. Events filter by the viewer's permissions. */
  @Get("work/done")
  getWorkDone(@CurrentUser() user: RequestUser, @RequireBranchId() branchId: string) {
    return this.work.doneToday(user, branchId);
  }

  /** Phone Work phase 3b: the batches behind the expiry plan row. */
  @RequirePermission("inventory.view")
  @Get("work/expiry-plan")
  getExpiryPlan(@CurrentUser() user: RequestUser, @RequireBranchId() branchId: string) {
    return this.work.expiryPlan(user, branchId);
  }

  /**
   * Phone Work phase 3: the people picker for work that doesn't exist yet, such as who counts a
   * new stocktake (`kind=stocktake.count`). Same people, order and checks as the assignees list.
   */
  @Get("work/people")
  listWorkPeople(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Query("kind") kind: string,
  ) {
    return this.workAssignment.pickPeopleForKind(user, branchId, kind);
  }

  @Get("work/:itemId/assignees")
  listWorkAssignees(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("itemId") itemId: string,
  ) {
    return this.workAssignment.pickAssignees(user, branchId, itemId);
  }

  @Get("work/:itemId/history")
  getWorkHistory(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("itemId") itemId: string,
  ) {
    return this.workAssignment.getHistory(user, branchId, itemId);
  }

  // `PUT work/:itemId/assignment` lives on DailyWorkEscalationController: it notifies the assignee.

  @Put("work/:itemId/priority")
  putWorkPriority(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("itemId") itemId: string,
    @Body() dto: DailyWorkPriorityDto,
  ) {
    return this.workAssignment.putPriority(user, branchId, itemId, dto);
  }

  /** W11 #145: personal snooze; the item look-up applies the caller's own permissions. */
  @Put("work/:itemId/snooze")
  putWorkSnooze(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("itemId") itemId: string,
    @Body() dto: DailyWorkSnoozeDto,
  ) {
    return this.workAssignment.snooze(user, branchId, itemId, dto);
  }

  @Delete("work/:itemId/snooze")
  deleteWorkSnooze(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("itemId") itemId: string,
  ) {
    return this.workAssignment.unsnooze(user, branchId, itemId);
  }

  /**
   * W11 #145 (decision 7 Dec 2026): how many management tasks wait on the web for the person
   * signed in at the counter. A number only: no titles or details reach a PIN-opened counter.
   */
  @CounterRoute()
  @Get("work/web-count")
  getCounterWebTaskCount(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
  ) {
    return this.work.webTaskCount(user, branchId);
  }

  /** Counter PIN sessions: expiry-review attention only (#173), not the full daily-work feed. */
  @CounterRoute()
  @Get("counter-attention")
  getCounterAttention(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
  ) {
    return this.work.get(
      user,
      branchId,
      { filter: "counter", category: "inventory", kind: "batch.expiry_review", page: 1, pageSize: 50 },
      { kinds: ["batch.expiry_review"], pageSize: 50 },
    );
  }

  @Get("performance-today")
  @RequirePermission("sales.view")
  getPerformanceToday(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
  ) {
    assertDailyWorkBranchesScopeEligible(user);
    if (!branchIncludedInOverview(user, branchId)) {
      throw new ForbiddenException("Branch performance is limited to assigned owners and managers");
    }
    return this.metrics.performanceToday(user, branchId);
  }

  @Get("sales-metrics")
  @RequirePermission("sales.view")
  getSalesMetrics(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
  ) {
    return this.metrics.sales(user, branchId);
  }

  @Get("stock-metrics")
  @RequirePermission("inventory.view")
  getStockMetrics(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
  ) {
    return this.metrics.stockMetrics(user, branchId);
  }

  @Get("layout")
  getLayout(@CurrentUser() user: RequestUser) {
    return this.layouts.getLayout(user.tenantId, user.userId);
  }

  @Put("layout")
  saveLayout(
    @CurrentUser() user: RequestUser,
    @Body() dto: SaveDashboardLayoutDto,
  ) {
    return this.layouts.saveLayout(user.tenantId, user.userId, dto);
  }

  @Delete("layout")
  resetLayout(@CurrentUser() user: RequestUser) {
    return this.layouts.resetLayout(user.tenantId, user.userId);
  }
}
