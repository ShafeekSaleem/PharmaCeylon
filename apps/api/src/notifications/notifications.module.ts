import { Module } from "@nestjs/common";
import { DashboardModule } from "../dashboard/dashboard.module";
import { NotificationRetentionService } from "./notification-retention.service";
import { NotificationsController } from "./notifications.controller";
import { NotificationsService } from "./notifications.service";

@Module({
  imports: [DashboardModule],
  controllers: [NotificationsController],
  providers: [NotificationsService, NotificationRetentionService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
