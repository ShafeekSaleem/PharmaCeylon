import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { tenantTransactionStorage } from "../prisma/tenant-transaction.store";

/** How long a notification is kept once it is read or dismissed (owner decision D5, N1 #391). */
export const KEEP_READ_OR_DISMISSED_DAYS = 90;
/** How long a notice that needs nothing is kept when nobody ever opened it (N1 review S4). */
export const KEEP_UNREAD_INFO_DAYS = 180;
/** How long a condition alert is kept once its condition has cleared. */
export const KEEP_RESOLVED_DAYS = 30;
/** Rows deleted per statement, so one sweep never holds a long lock. */
export const RETENTION_BATCH = 5_000;
/** How often the sweep runs. It also runs once when the API starts. */
const SWEEP_INTERVAL_MS = 60 * 60_000;

/**
 * Deletes notifications nobody needs any more (D5): read or dismissed ones after 90 days, and
 * condition alerts 30 days after they cleared, and unread notices that need nothing after 180
 * days. A condition alert whose condition still holds is kept, read or dismissed (deleting it
 * would only bring it back as new), and so is an unread notice that still needs action.
 * The audit log keeps the business record, so nothing of legal value goes with them.
 */
@Injectable()
export class NotificationRetentionService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationRetentionService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    // Unit tests reach module init with a partial Prisma stand-in: nothing to sweep there.
    if (typeof this.prisma?.$executeRaw !== "function") return;
    void this.sweep();
    this.timer = setInterval(() => void this.sweep(), SWEEP_INTERVAL_MS);
    // Never hold the process open just to sweep.
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Runs one sweep and returns how many notifications it deleted. Never throws. */
  async sweep(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let deleted = 0;
    try {
      /*
       * tenant-scope: system-auth — interval clean-up across every tenant, not a request path.
       * A per-tenant sweep would skip tenants nobody signed in to; the filter only matches rows
       * past their keep date, and deleting one changes nothing anyone can still act on.
       */
      await tenantTransactionStorage.exit(async () => {
        for (;;) {
          const count = await this.prisma.$executeRaw`
            DELETE FROM notification
             WHERE id IN (
               SELECT id FROM notification
                WHERE resolved_at < now() - ${KEEP_RESOLVED_DAYS} * interval '1 day'
                   -- A dismissed condition alert whose condition still holds stays: deleting it
                   -- would bring it back as new (N1 review S4).
                   OR (archived_at < now() - ${KEEP_READ_OR_DISMISSED_DAYS} * interval '1 day'
                       AND (source <> 'operational_scan' OR resolved_at IS NOT NULL))
                   OR (resolved_at IS NULL
                       AND source <> 'operational_scan'
                       AND read_at < now() - ${KEEP_READ_OR_DISMISSED_DAYS} * interval '1 day')
                   -- Never opened and nothing to do: gone after 180 days.
                   OR (resolved_at IS NULL
                       AND source <> 'operational_scan'
                       AND read_at IS NULL
                       AND requires_action = false
                       AND created_at < now() - ${KEEP_UNREAD_INFO_DAYS} * interval '1 day')
                LIMIT ${RETENTION_BATCH})`;
          deleted += count;
          if (count < RETENTION_BATCH) break;
        }
      });
      if (deleted > 0) this.logger.log(`Deleted ${deleted} expired notification(s).`);
    } catch (error) {
      // A failed sweep must never take the process down; the next one tries again.
      this.logger.error(
        `Notification clean-up failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      this.running = false;
    }
    return deleted;
  }
}
