import { Controller, Get, Param, Query } from "@nestjs/common";
import { CurrentUser } from "../security/decorators/current-user.decorator";
import { RequireBranchId } from "../security/decorators/require-branch.decorator";
import { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { ManagementInsightsService } from "./management-insights.service";

@Controller("dashboard/insights")
export class ManagementInsightsController {
  constructor(private readonly insights: ManagementInsightsService) {}
  // Each widget checks its own permissions across every participating branch.
  @Get(":widget")
  read(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("widget") widget: string,
    @Query("scope") scope = "branch",
  ) {
    return this.insights.read(user, branchId, scope, widget);
  }
}
