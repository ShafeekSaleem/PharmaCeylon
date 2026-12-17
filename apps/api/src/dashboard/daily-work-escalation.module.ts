import { Module } from "@nestjs/common";
import { NotificationsModule } from "../notifications/notifications.module";
import { DailyWorkEscalationController } from "./daily-work-escalation.controller";
import { DashboardModule } from "./dashboard.module";
import { WorkTodoController } from "./work-todo.controller";

@Module({
  imports: [DashboardModule, NotificationsModule],
  controllers: [DailyWorkEscalationController, WorkTodoController],
})
export class DailyWorkEscalationModule {}
