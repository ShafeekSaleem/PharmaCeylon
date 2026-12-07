import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module";
import { SetupModule } from "../setup/setup.module";
import { DashboardController } from "./dashboard.controller";
import { DashboardLayoutService } from "./dashboard-layout.service";
import { DailyWorkAssignmentService } from "./daily-work-assignment.service";
import { DailyWorkService } from "./daily-work.service";
import { DashboardMetricsService } from "./dashboard-metrics.service";

@Module({
  imports: [SetupModule, AuditModule],
  controllers: [DashboardController],
  providers: [
    DashboardLayoutService,
    DailyWorkService,
    DailyWorkAssignmentService,
    DashboardMetricsService,
  ],
  exports: [DailyWorkService, DailyWorkAssignmentService],
})
export class DashboardModule {}
