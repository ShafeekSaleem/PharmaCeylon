import { Module } from "@nestjs/common";
import { DashboardModule } from "../dashboard/dashboard.module";
import { NotificationCounterService } from "./notification-counter.service";
import { NotificationInboxService } from "./notification-inbox.service";
import { NotificationRetentionService } from "./notification-retention.service";
import { NotificationScanService } from "./notification-scan.service";
import { NotificationsController } from "./notifications.controller";
import { NotificationsService } from "./notifications.service";

@Module({
  imports: [DashboardModule],
  controllers: [NotificationsController],
  providers: [
    NotificationsService,
    NotificationInboxService,
    NotificationCounterService,
    NotificationRetentionService,
    NotificationScanService,
  ],
  exports: [NotificationsService],
})
export class NotificationsModule {}
