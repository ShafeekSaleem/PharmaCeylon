import { Injectable, Logger } from "@nestjs/common";
import { NotificationSeverity } from "@prisma/client";
import { formatDisplayDateTime } from "@pharmaceylon/shared";
import { NotificationsService } from "../notifications/notifications.service";
import { PrismaService } from "../prisma/prisma.service";
import { offlineAuthorityCutoff } from "./grant-cutoff";
import { branchTimeZone } from "./journal/branch-time-zone";

/**
 * W6 #68 lost-device reporting: tells the branch's alert recipients (Settings → Counter alerts,
 * `device_lost`) that a counter's key was reported lost or revoked, and — the part people miss —
 * how long a lost offline counter may keep selling on the permission it already holds, because
 * the server can't reach it to stop it sooner.
 */
@Injectable()
export class LostDeviceAlerts {
  private readonly logger = new Logger(LostDeviceAlerts.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Sent after the revocation has committed; a failure to notify never undoes it. */
  async reported(
    tenantId: string,
    branchId: string,
    enrollmentId: string,
    reason: string,
    actorUserId: string,
    now: Date = new Date(),
  ): Promise<void> {
    try {
      const facts = await this.prisma.$transaction(async (tx) => {
        const enrollment = await tx.terminalEnrollment.findFirst({
          where: { tenantId, branchId, id: enrollmentId },
          select: {
            terminal: {
              select: {
                id: true,
                label: true,
                counter: { select: { label: true } },
              },
            },
          },
        });
        // D11's own reading of what the server issued to this key.
        const { lastGrantExpiresAt } = await offlineAuthorityCutoff(tx, {
          tenantId,
          branchId,
          enrollmentId,
        });
        return {
          computer: enrollment?.terminal.label ?? "A computer",
          counter: enrollment?.terminal.counter?.label ?? null,
          terminalId: enrollment?.terminal.id ?? null,
          expiresAt: lastGrantExpiresAt,
          timeZone: await branchTimeZone(tx, tenantId, branchId),
        };
      });
      const where = facts.counter
        ? `${facts.counter} (${facts.computer})`
        : facts.computer;
      const offline =
        facts.expiresAt !== null && facts.expiresAt > now.getTime()
          ? ` It holds offline permission until ${formatDisplayDateTime(facts.expiresAt, { timeZone: facts.timeZone })} and may keep selling offline until then; the server can't reach it to stop it sooner.`
          : "";
      await this.notifications.notifyCounterAlert(
        tenantId,
        branchId,
        "device_lost",
        {
          severity: NotificationSeverity.warning,
          // Accurate whatever the reason says: the web's only revoke is Report lost.
          title: `Key revoked on ${where} (reported lost)`,
          message: `Reason: ${reason}. Its key no longer works online.${offline} Retire it to free the counter for a replacement, or enroll it again if it turns up.`,
          actionLabel: "Open counters",
          actionHref: "/settings/counters",
          entityId: facts.terminalId ?? enrollmentId,
        },
        actorUserId,
      );
    } catch (error) {
      this.logger.error(
        `Couldn't send the lost-device alert for enrollment ${enrollmentId}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
