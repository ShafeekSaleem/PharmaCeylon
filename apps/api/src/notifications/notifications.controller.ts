import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import { CounterRoute } from "../security/decorators/counter-route.decorator";
import { CurrentUser } from "../security/decorators/current-user.decorator";
import { RequireBranchId } from "../security/decorators/require-branch.decorator";
import {
  AuthenticatedRequest,
  RequestUser,
} from "../security/interfaces/authenticated-request.interface";
import { ListNotificationsDto, UnreadCountDto } from "./dto/list-notifications.dto";
import { BulkNotificationsDto, SnoozeNotificationDto } from "./dto/notification-actions.dto";
import { CounterNotificationsSyncDto } from "./dto/counter-notifications.dto";
import { NotificationCounterService } from "./notification-counter.service";
import { NotificationInboxService } from "./notification-inbox.service";
import { NotificationPushService } from "./notification-push.service";
import { ForgetPushDeviceDto, PushDeviceDto } from "./dto/push-device.dto";
import { UpdateNotificationPreferencesDto } from "./dto/update-notification-preferences.dto";
import { NotificationsService } from "./notifications.service";

@Controller("notifications")
export class NotificationsController {
  constructor(
    private readonly notifications: NotificationsService,
    private readonly inbox: NotificationInboxService,
    private readonly counter: NotificationCounterService,
    private readonly push: NotificationPushService,
  ) {}

  /**
   * N1 #391 PR 5: the desktop counter's drawer and critical banner. Only notices about this
   * counter's own work; management tasks stay a count (`GET /dashboard/work/web-count`).
   */
  @CounterRoute()
  @Get("counter")
  counterList(@CurrentUser() user: RequestUser, @RequireBranchId() branchId: string) {
    return this.counter.list(user, branchId);
  }

  /** Read, dismiss and snooze from the counter, including those kept through an outage. */
  @CounterRoute()
  @Patch("counter/sync")
  counterSync(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Body() dto: CounterNotificationsSyncDto,
  ) {
    return this.counter.sync(user, branchId, dto);
  }

  @Get()
  list(
    @CurrentUser() user: RequestUser,
    @Req() req: AuthenticatedRequest,
    @Query() query: ListNotificationsDto,
  ) {
    return this.notifications.list(user, req.branchId, query);
  }

  @Get("unread-count")
  unreadCount(
    @CurrentUser() user: RequestUser,
    @Req() req: AuthenticatedRequest,
    @Query() query: UnreadCountDto,
  ) {
    return this.notifications.unreadCount(user, req.branchId, query);
  }

  @Get("preferences")
  async preferences(@CurrentUser() user: RequestUser) {
    const preferences = await this.notifications.getPreferences(user.tenantId, user.userId);
    return this.notifications.preferencesView(user, preferences);
  }

  @Patch("preferences")
  async updatePreferences(
    @CurrentUser() user: RequestUser,
    @Body() dto: UpdateNotificationPreferencesDto,
  ) {
    const preferences = await this.notifications.updatePreferences(
      user.tenantId,
      user.userId,
      dto,
    );
    return this.notifications.preferencesView(user, preferences);
  }

  @Patch("read-all")
  markAllRead(
    @CurrentUser() user: RequestUser,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.notifications.markAllRead(
      user.tenantId,
      user.userId,
      req.branchId,
      user.branchRoles.map((entry) => entry.branchId),
    );
  }

  /** N1 #391: one action (read, unread, archive, restore, snooze) on several notifications. */
  @Patch("bulk")
  bulk(@CurrentUser() user: RequestUser, @Body() dto: BulkNotificationsDto) {
    return this.inbox.bulk(user, dto);
  }

  /** N1 review: the task behind a notification, for "Assign to" on the web. */
  @Get(":id/task")
  task(
    @CurrentUser() user: RequestUser,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.inbox.task(user, id);
  }

  @Patch(":id/read")
  markRead(
    @CurrentUser() user: RequestUser,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.notifications.markRead(user.tenantId, user.userId, id);
  }

  @Patch(":id/archive")
  archive(
    @CurrentUser() user: RequestUser,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.notifications.archive(user.tenantId, user.userId, id);
  }

  @Patch(":id/unread")
  markUnread(
    @CurrentUser() user: RequestUser,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.inbox.markUnread(user, id);
  }

  @Patch(":id/restore")
  restore(
    @CurrentUser() user: RequestUser,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.inbox.restore(user, id);
  }

  @Patch(":id/snooze")
  snooze(
    @CurrentUser() user: RequestUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: SnoozeNotificationDto,
  ) {
    return this.inbox.snooze(user, id, dto);
  }

  @Patch(":id/unsnooze")
  unsnooze(
    @CurrentUser() user: RequestUser,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.inbox.unsnooze(user, id);
  }

  /** M2 #398 Phase 3: the phone app registers its push token after sign-in. Phones only. */
  @Post("devices")
  registerDevice(@CurrentUser() user: RequestUser, @Body() dto: PushDeviceDto) {
    return this.push.registerDevice(user, dto.token, dto.platform);
  }

  /** M2 #398 Phase 3: sign-out on the phone; removes only the caller's own token. */
  @Delete("devices")
  forgetDevice(@CurrentUser() user: RequestUser, @Body() dto: ForgetPushDeviceDto) {
    return this.push.forgetDevice(user, dto.token);
  }

  /** M2 #398 Phase 3: one notification, for the phone opening a push. Declared last so the
   *  named routes above are matched first. */
  @Get(":id")
  one(@CurrentUser() user: RequestUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.inbox.one(user, id);
  }
}
