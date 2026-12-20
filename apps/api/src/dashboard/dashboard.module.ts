import { ReportsModule } from "../reports/reports.module";
import { AnalyticsModule } from "../analytics/analytics.module";
import { ManagementInsightsController } from "./management-insights.controller";
import { ManagementInsightsService } from "./management-insights.service";
import { WidgetInsightsController } from "./widget-insights.controller";
import { WidgetInsightsService } from "./widget-insights.service";
import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module";
import { SetupModule } from "../setup/setup.module";
import { DashboardController } from "./dashboard.controller";
import { DashboardLayoutService } from "./dashboard-layout.service";
import { DailyWorkAssignmentService } from "./daily-work-assignment.service";
import { DailyWorkService } from "./daily-work.service";
import { DashboardMetricsService } from "./dashboard-metrics.service";
import { WorkTodoService } from "./work-todo.service";

@Module({
  imports: [SetupModule, AuditModule, ReportsModule, AnalyticsModule],
  controllers: [DashboardController, ManagementInsightsController, WidgetInsightsController],
  providers: [
    ManagementInsightsService,
    WidgetInsightsService,
    DashboardLayoutService,
    DailyWorkService,
    DailyWorkAssignmentService,
    DashboardMetricsService,
    WorkTodoService,
  ],
  exports: [DailyWorkService, DailyWorkAssignmentService, WorkTodoService, DashboardMetricsService],
})
export class DashboardModule {}
