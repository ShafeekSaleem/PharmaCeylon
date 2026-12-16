import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { Notification } from "@prisma/client";
import { DailyWorkAssignmentService } from "../dashboard/daily-work-assignment.service";
import { DEFAULT_TENANT_TIMEZONE, safeTimeZone } from "../common/business-date.util";
import { PrismaService } from "../prisma/prisma.service";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import type { BulkNotificationsDto, SnoozeNotificationDto } from "./dto/notification-actions.dto";
import {
  NOTIFICATION_SNOOZE_MAX_MS,
  notificationActions,
  snoozeUntil,
  workItemId,
  workTaskId,
  type BranchClock,
} from "./notification-actions";
import { branchScope, NotificationsService } from "./notifications.service";
import { phoneWords } from "./notification-phone-words";

/**
 * N1 #391 (PR 3): what a person does with their own notifications beyond read and dismiss:
 * snooze and unsnooze, restore a dismissed one, mark unread, and the same in bulk.
 *
 * Every call touches only the caller's own rows. None of them decides anything: approving or
 * rejecting from a notification calls the module's own approval (owner decision D1).
 */
@Injectable()
export class NotificationInboxService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly work: DailyWorkAssignmentService,
  ) {}

  /**
   * Hide a notification until a preset or a time (at most 3 days). It comes back unread. A task
   * notification snoozes its Daily work task instead, under the task's own rules (never blocked,
   * overdue or recovery work), so the dashboard and the bell stay in step.
   */
  async snooze(
    user: RequestUser,
    id: string,
    dto: SnoozeNotificationDto,
    /** When the snooze was pressed, for one kept through a counter outage (N1 review). */
    opts: { from?: Date } = {},
  ) {
    const row = await this.findOwned(user, id);
    const now = Date.now();
    const from =
      opts.from && !Number.isNaN(opts.from.getTime()) && opts.from.getTime() < now
        ? opts.from
        : new Date(now);
    const until = dto.until
      ? new Date(dto.until)
      : snoozeUntil(dto.preset!, await this.clock(user, row), from);
    // A snooze pressed offline that has already run its course: nothing left to hide.
    if (opts.from && !dto.until && until.getTime() <= now) return this.present(row);
    if (Number.isNaN(until.getTime()) || until.getTime() <= now) {
      throw new BadRequestException("until must be in the future");
    }
    if (until.getTime() > now + NOTIFICATION_SNOOZE_MAX_MS) {
      throw new BadRequestException("A notification can be snoozed for at most 3 days");
    }
    const itemId = workItemId(row.dedupeKey, row.branchId);
    if (itemId && row.branchId && !row.resolvedAt) {
      // Throws `cannot_snooze` (422) for blocked, overdue and recovery tasks.
      await this.work.snooze(this.at(user, row.branchId), row.branchId, itemId, {
        until: until.toISOString(),
      });
    }
    return this.present(
      await this.prisma.notification.update({
        where: { id, tenantId: user.tenantId, recipientUserId: user.userId },
        data: { snoozedUntil: until, readAt: null },
      }),
    );
  }

  /** Bring a snoozed notification (and its task) back now. Not snoozed: nothing changes. */
  async unsnooze(user: RequestUser, id: string) {
    const row = await this.findOwned(user, id);
    const itemId = workItemId(row.dedupeKey, row.branchId);
    if (itemId && row.branchId) {
      await this.work.unsnooze(this.at(user, row.branchId), row.branchId, itemId);
      // The task is back on the list: let the next look rebuild it at once.
      await this.notifications.clearRefreshThrottle(user.tenantId, user.userId);
    }
    return this.present(
      await this.prisma.notification.update({
        where: { id, tenantId: user.tenantId, recipientUserId: user.userId },
        data: { snoozedUntil: null },
      }),
    );
  }

  /**
   * N1 review: the Daily work task behind a notification, fresh, so the web can offer "Assign
   * to" (assignee, version and whether this person may assign). Gone or finished: 404.
   */
  async task(user: RequestUser, id: string) {
    const row = await this.findOwned(user, id);
    const itemId = workTaskId(row.metadata);
    if (!itemId || !row.branchId || row.resolvedAt) {
      throw new NotFoundException("This notification has no open task");
    }
    const item = await this.notifications.findTask(this.at(user, row.branchId), row.branchId, itemId);
    if (!item) throw new NotFoundException("This task is done or no longer waiting");
    return item;
  }

  /** Undo a dismiss. */
  async restore(user: RequestUser, id: string) {
    await this.findOwned(user, id);
    return this.present(
      await this.prisma.notification.update({
        where: { id, tenantId: user.tenantId, recipientUserId: user.userId },
        data: { archivedAt: null },
      }),
    );
  }

  async markUnread(user: RequestUser, id: string) {
    await this.findOwned(user, id);
    return this.present(
      await this.prisma.notification.update({
        where: { id, tenantId: user.tenantId, recipientUserId: user.userId },
        data: { readAt: null },
      }),
    );
  }

  /**
   * One action on up to 100 of the caller's notifications. Each is done on its own, so one that
   * can't be (a task that may not be snoozed, one that is gone) doesn't stop the rest.
   */
  async bulk(user: RequestUser, dto: BulkNotificationsDto) {
    if (dto.action === "snooze" && !dto.preset && !dto.until) {
      throw new BadRequestException("Choose how long to snooze for");
    }
    const done: string[] = [];
    const failed: Array<{ id: string; reason: string }> = [];
    for (const id of [...new Set(dto.ids)]) {
      try {
        switch (dto.action) {
          case "read":
            await this.notifications.markRead(user.tenantId, user.userId, id);
            break;
          case "unread":
            await this.markUnread(user, id);
            break;
          case "archive":
            await this.notifications.archive(user.tenantId, user.userId, id);
            break;
          case "restore":
            await this.restore(user, id);
            break;
          case "snooze":
            await this.snooze(user, id, { preset: dto.preset, until: dto.until });
            break;
        }
        done.push(id);
      } catch (error) {
        failed.push({ id, reason: reasonOf(error) });
      }
    }
    return { done, failed };
  }

  /**
   * M2 #398 Phase 3: one of the caller's notifications, for the phone opening a push. Like the
   * list with "All branches": a notice at a branch the person no longer works at stays hidden.
   */
  async one(user: RequestUser, id: string) {
    const branchIds = (user.branchRoles ?? []).map((entry) => entry.branchId);
    const row = await this.prisma.notification.findFirst({
      where: {
        id,
        tenantId: user.tenantId,
        recipientUserId: user.userId,
        ...branchScope(undefined, branchIds),
      },
      include: { branch: { select: { id: true, name: true, code: true } } },
    });
    if (!row) throw new NotFoundException("Notification not found");
    return { ...row, ...phoneWords(row), actions: notificationActions(row) };
  }

  private present(row: Notification) {
    return { ...row, ...phoneWords(row), actions: notificationActions(row) };
  }

  private async findOwned(user: RequestUser, id: string) {
    const row = await this.prisma.notification.findFirst({
      where: { id, tenantId: user.tenantId, recipientUserId: user.userId },
    });
    if (!row) throw new NotFoundException("Notification not found");
    return row;
  }

  /** The caller as Daily work reads them at that branch (their roles there decide the task). */
  private at(user: RequestUser, branchId: string): RequestUser {
    if (!user.branchRoles.some((role) => role.branchId === branchId)) {
      throw new NotFoundException("Notification not found");
    }
    return user;
  }

  private async clock(user: RequestUser, row: Notification): Promise<BranchClock> {
    if (!row.branchId) return { timeZone: DEFAULT_TENANT_TIMEZONE, hours: null };
    const branch = await this.prisma.branch.findFirst({
      where: { tenantId: user.tenantId, id: row.branchId },
      select: { timezone: true, operatingHours: true },
    });
    return {
      timeZone: safeTimeZone(branch?.timezone),
      hours: (branch?.operatingHours as BranchClock["hours"]) ?? null,
    };
  }
}

function reasonOf(error: unknown): string {
  const response = (error as { getResponse?: () => unknown }).getResponse?.();
  if (response && typeof response === "object") {
    const body = response as { code?: unknown; reason?: unknown; message?: unknown };
    if (typeof body.reason === "string") return body.reason;
    if (typeof body.code === "string") return body.code;
    if (typeof body.message === "string") return body.message;
  }
  return error instanceof Error ? error.message : "failed";
}
