import { Module } from "@nestjs/common";
import { DashboardModule } from "../dashboard/dashboard.module";
import { EmailConfigStartupValidator } from "../email/email-config";
import { NotificationCounterService } from "./notification-counter.service";
import { NotificationInboxService } from "./notification-inbox.service";
import { NotificationRetentionService } from "./notification-retention.service";
import { NotificationEmailService } from "./notification-email.service";
import { NotificationPushService } from "./notification-push.service";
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
    NotificationEmailService,
    NotificationPushService,
    EmailConfigStartupValidator,
  ],
  exports: [NotificationsService],
})
export class NotificationsModule {}
