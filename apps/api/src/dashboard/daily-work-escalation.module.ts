import { Module } from "@nestjs/common";
import { NotificationsModule } from "../notifications/notifications.module";
import { DailyWorkEscalationController } from "./daily-work-escalation.controller";
import { DashboardModule } from "./dashboard.module";

@Module({
  imports: [DashboardModule, NotificationsModule],
  controllers: [DailyWorkEscalationController],
})
export class DailyWorkEscalationModule {}
