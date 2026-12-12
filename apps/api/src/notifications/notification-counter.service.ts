import { BadRequestException, Injectable } from "@nestjs/common";
import { NotificationCategory, Prisma, type Notification } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import type { CounterNotificationsSyncDto } from "./dto/counter-notifications.dto";
import { NotificationInboxService } from "./notification-inbox.service";
import { notSnoozed, NotificationsService } from "./notifications.service";
import { workKind } from "./notification-actions";

/** Where the desktop counter opens a notification: its own screens, never a web page. */
export type CounterTarget = "work" | "counter" | "stock";

/** The most a counter list carries; the drawer shows the newest. */
const COUNTER_LIST_LIMIT = 50;

/**
 * N1 #391 PR 5: what a desktop counter may show. W11 (7 Dec 2026) keeps management task titles
 * off the counter, so a PIN-opened counter sees only notices about this counter's own work:
 * - work waiting at the counter (Daily work items whose place is the counter),
 * - counter alerts (check-ins, the offline journal, the counter's permission and snapshot),
 * - the branch's stock condition alerts (low stock, expiry), which the counter sells against.
 * Everything else stays a count ("N tasks need you on the web").
 */
export function counterSafeWhere(branchId: string): Prisma.NotificationWhereInput {
  return {
    branchId,
    OR: [
      { metadata: { path: ["where"], equals: "counter" } },
      { entityType: { startsWith: "counter_alert." } },
      {
        source: "operational_scan",
        category: { in: [NotificationCategory.inventory, NotificationCategory.expiry] },
      },
    ],
  };
}

export function counterTarget(row: Pick<Notification, "entityType" | "category" | "metadata">): CounterTarget {
  if (row.entityType?.startsWith("counter_alert.")) return "counter";
  if (workKind(row.metadata)) return "work";
  return "stock";
}

@Injectable()
export class NotificationCounterService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly inbox: NotificationInboxService,
  ) {}

  /**
   * The counter's drawer and banner: open, unsnoozed notices for the signed-in person at this
   * branch that the counter may show, newest first, with whether they want the critical banner.
   */
  async list(user: RequestUser, branchId: string) {
    const now = new Date();
    const where: Prisma.NotificationWhereInput = {
      AND: [
        {
          tenantId: user.tenantId,
          recipientUserId: user.userId,
          archivedAt: null,
          resolvedAt: null,
          ...notSnoozed(now),
        },
        counterSafeWhere(branchId),
      ],
    };
    const [rows, unread, preferences] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: COUNTER_LIST_LIMIT,
      }),
      this.prisma.notification.count({ where: { AND: [where, { readAt: null }] } }),
      this.notifications.getPreferences(user.tenantId, user.userId),
    ]);
    return {
      asOf: now.toISOString(),
      unread,
      bannerEnabled: preferences.desktopBannerEnabled,
      items: rows.map((row) => ({
        id: row.id,
        category: row.category,
        severity: row.severity,
        title: row.title,
        message: row.message,
        requiresAction: row.requiresAction,
        readAt: row.readAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
        target: counterTarget(row),
      })),
    };
  }

  /**
   * Read, dismiss and snooze made at the counter, sent together (and again after an outage, in
   * the order they were made). Each is done on its own; one that can't be (gone, not the
   * counter's, a task that may not be snoozed) is reported and doesn't stop the rest.
   */
  async sync(user: RequestUser, branchId: string, dto: CounterNotificationsSyncDto) {
    const ids = [...new Set(dto.ops.map((op) => op.id))];
    const allowed = new Set(
      (
        await this.prisma.notification.findMany({
          where: {
            AND: [
              { tenantId: user.tenantId, recipientUserId: user.userId, id: { in: ids } },
              counterSafeWhere(branchId),
            ],
          },
          select: { id: true },
        })
      ).map((row) => row.id),
    );
    const done: string[] = [];
    const failed: Array<{ id: string; reason: string }> = [];
    for (const op of dto.ops) {
      if (!allowed.has(op.id)) {
        failed.push({ id: op.id, reason: "not_found" });
        continue;
      }
      try {
        switch (op.action) {
          case "read":
            await this.notifications.markRead(user.tenantId, user.userId, op.id);
            break;
          case "archive":
            await this.notifications.archive(user.tenantId, user.userId, op.id);
            break;
          case "snooze":
            if (!op.preset) throw new BadRequestException("Choose how long to snooze for");
            await this.inbox.snooze(user, op.id, { preset: op.preset }, {
              from: op.at ? new Date(op.at) : undefined,
            });
            break;
        }
        done.push(op.id);
      } catch (error) {
        failed.push({ id: op.id, reason: reasonOf(error) });
      }
    }
    return { done, failed };
  }
}

function reasonOf(error: unknown): string {
  const response = (error as { getResponse?: () => unknown }).getResponse?.();
  if (response && typeof response === "object") {
    const body = response as { code?: unknown; message?: unknown };
    if (typeof body.code === "string") return body.code;
    if (typeof body.message === "string") return body.message;
  }
  return error instanceof Error ? error.message : "failed";
}
