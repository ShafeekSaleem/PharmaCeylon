import { Injectable, Logger } from "@nestjs/common";
import { NotificationSeverity, Prisma } from "@prisma/client";
import { formatDisplayDateTime } from "@pharmaceylon/shared";
import { NotificationsService } from "../notifications/notifications.service";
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

  constructor(private readonly notifications: NotificationsService) {}

  /**
   * Written in the revocation's own transaction, so the alert can't be lost to a crash between
   * commit and notify: notifications are rows in the same database, and they commit with the
   * revocation or not at all. It runs behind a savepoint, so a failure here rolls back only the
   * alert and is logged; it never stops a device being reported lost.
   */
  async reported(
    tx: Prisma.TransactionClient,
    tenantId: string,
    branchId: string,
    enrollmentId: string,
    reason: string,
    actorUserId: string,
    now: Date = new Date(),
  ): Promise<void> {
    // Outside the try on purpose: if the savepoint can't be set (e.g. the connection dropped), the revocation fails with it rather than committing without its alert.
    await tx.$executeRaw`SAVEPOINT lost_device_alert`;
    try {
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
      const facts = {
        computer: enrollment?.terminal.label ?? "A computer",
        counter: enrollment?.terminal.counter?.label ?? null,
        terminalId: enrollment?.terminal.id ?? null,
        expiresAt: lastGrantExpiresAt,
        timeZone: await branchTimeZone(tx, tenantId, branchId),
      };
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
          // One revocation per enrollment: a retried report lands once.
          eventKey: `device_lost:${enrollmentId}`,
        },
        actorUserId,
        tx,
      );
      await tx.$executeRaw`RELEASE SAVEPOINT lost_device_alert`;
    } catch (error) {
      await tx.$executeRaw`ROLLBACK TO SAVEPOINT lost_device_alert`;
      this.logger.error(
        `Couldn't send the lost-device alert for enrollment ${enrollmentId}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
