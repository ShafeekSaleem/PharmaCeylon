import { Controller, Get, Query } from "@nestjs/common";
import { CurrentUser } from "../security/decorators/current-user.decorator";
import { RequireBranchId } from "../security/decorators/require-branch.decorator";
import { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { WidgetInsightsService } from "./widget-insights.service";

/**
 * Widget insights (Dec 20, 2026): the short notes under each dashboard widget. No single
 * permission here: each widget's notes need that widget's own permissions at every branch in
 * scope, checked in the service, and a widget the viewer can't see is simply left out.
 */
@Controller("dashboard/widget-insights")
export class WidgetInsightsController {
  constructor(private readonly insights: WidgetInsightsService) {}

  @Get()
  read(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Query("scope") scope = "branch",
  ) {
    return this.insights.read(user, branchId, scope);
  }
}
