import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { NotificationCategory, NotificationSeverity, RoleName } from "@prisma/client";
import {
  OWNER_DIGEST_KINDS,
  ownerDigestNoticeKey,
  type OwnerDigestKind,
} from "@pharmaceylon/shared";
import { activeMemberIds } from "../../notifications/notification-members";
import { PrismaService } from "../../prisma/prisma.service";
import { TenantTransactionContext } from "../../prisma/tenant-transaction-context.service";
import { tenantTransactionStorage } from "../../prisma/tenant-transaction.store";
import { DIGEST_SOURCE } from "./digest.service";
import { digestNoticeText, ownerDigestDue } from "./digest-rules";

/** How often due summaries are looked for. */
export const DEFAULT_DIGEST_INTERVAL_MS = 5 * 60_000;

type Recipient = { tenantId: string; userId: string };

/**
 * Phone app plan, Phase 3 item 1: puts the morning summary (07:30, yesterday) and the
 * day-close summary (the picked time, today) in each owner's and manager's Alerts, once per
 * kind and pharmacy day. `NotificationPushService` then pushes it like any new alert, with
 * generic words (D5): "Your morning summary is ready."
 *
 * Only for people with the phone app signed in, push on and that summary on; others have the
 * web and the daily email. The notice's dedupe key is the claim, so several API servers never
 * make two. `PHONE_DIGEST_INTERVAL_MS` sets the interval; 0 turns it off. Off under Jest.
 */
@Injectable()
export class OwnerDigestSchedulerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OwnerDigestSchedulerService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @Optional() private readonly tenantTx?: TenantTransactionContext,
  ) {}

  private inTenant<T>(tenantId: string, work: () => Promise<T>): Promise<T> {
    return this.tenantTx ? this.tenantTx.run({ tenantId }, () => work()) : work();
  }

  intervalMs(): number {
    const configured = this.config?.get<string>("PHONE_DIGEST_INTERVAL_MS");
    if (configured !== undefined && configured !== "") {
      const value = Number(configured);
      return Number.isFinite(value) && value > 0 ? value : 0;
    }
    return process.env.NODE_ENV === "test" ? 0 : DEFAULT_DIGEST_INTERVAL_MS;
  }

  onModuleInit(): void {
    if (typeof this.prisma?.notification?.createMany !== "function") return;
    const interval = this.intervalMs();
    if (!interval) return;
    this.timer = setInterval(() => void this.run(), interval);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** One pass. Returns how many summaries were put in Alerts. Never throws. */
  async run(opts: { tenantId?: string; now?: Date } = {}): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let made = 0;
    try {
      await tenantTransactionStorage.exit(async () => {
        const now = opts.now ?? new Date();
        for (const [tenantId, userIds] of await this.recipients(opts.tenantId, now)) {
          try {
            made += await this.inTenant(tenantId, () => this.forTenant(tenantId, userIds, now));
          } catch (error) {
            this.logger.warn(
              `Couldn't make phone summaries for tenant ${tenantId}: ${
                error instanceof Error ? error.message : String(error)
              }`,
            );
          }
        }
      });
    } catch (error) {
      this.logger.error(
        `Phone summaries failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      this.running = false;
    }
    return made;
  }

  /** Owners and managers of an active branch with a phone still signed in, per pharmacy. */
  private async recipients(tenantId: string | undefined, now: Date) {
    /*
     * tenant-scope: system-auth — interval job across every tenant, not a request path. Each
     * row carries its tenant, and every later read and write is bound to it.
     */
    const phones = await this.prisma.session.findMany({
      where: {
        ...(tenantId ? { tenantId } : {}),
        client: "phone",
        revokedAt: null,
        expiresAt: { gt: now },
      },
      select: { tenantId: true, userId: true },
      distinct: ["tenantId", "userId"],
    });
    if (phones.length === 0) return new Map<string, string[]>();
    const roles = await this.prisma.userBranchRole.findMany({
      where: {
        OR: phones.map((phone: Recipient) => ({ tenantId: phone.tenantId, userId: phone.userId })),
        role: { in: [RoleName.owner, RoleName.manager] },
        user: { isActive: true },
        branch: { isActive: true },
      },
      select: { tenantId: true, userId: true },
    });
    const byTenant = new Map<string, string[]>();
    for (const row of roles) {
      const list = byTenant.get(row.tenantId) ?? [];
      if (!list.includes(row.userId)) list.push(row.userId);
      byTenant.set(row.tenantId, list);
    }
    return byTenant;
  }

  private async forTenant(tenantId: string, userIds: string[], now: Date): Promise<number> {
    const [tenant, active, preferences] = await Promise.all([
      this.prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { timezone: true, isActive: true },
      }),
      activeMemberIds(this.prisma, tenantId, userIds),
      this.prisma.notificationPreference.findMany({
        where: { tenantId, userId: { in: userIds } },
        select: {
          userId: true,
          pushEnabled: true,
          phoneMorningSummary: true,
          phoneCloseSummary: true,
          phoneCloseSummaryTime: true,
        },
      }),
    ]);
    if (!tenant?.isActive) return 0;
    const prefs = new Map(preferences.map((pref) => [pref.userId, pref]));
    const rows = [];
    for (const userId of userIds) {
      if (!active.has(userId)) continue;
      const pref = prefs.get(userId);
      if (pref?.pushEnabled === false) continue;
      for (const kind of OWNER_DIGEST_KINDS) {
        if (!wants(pref, kind)) continue;
        const dateKey = ownerDigestDue(kind, tenant.timezone, pref?.phoneCloseSummaryTime, now);
        if (!dateKey) continue;
        const text = digestNoticeText(kind);
        rows.push({
          tenantId,
          recipientUserId: userId,
          branchId: null,
          category: NotificationCategory.system,
          severity: NotificationSeverity.info,
          title: text.title,
          message: text.message,
          actionLabel: "Open",
          actionHref: "/dashboard",
          dedupeKey: ownerDigestNoticeKey(kind, dateKey),
          source: DIGEST_SOURCE,
          metadata: { digest: kind, date: dateKey },
          requiresAction: false,
        });
      }
    }
    if (rows.length === 0) return 0;
    const created = await this.prisma.notification.createMany({ data: rows, skipDuplicates: true });
    return created.count;
  }
}

function wants(
  pref: { phoneMorningSummary: boolean; phoneCloseSummary: boolean } | undefined,
  kind: OwnerDigestKind,
): boolean {
  if (!pref) return true;
  return kind === "morning" ? pref.phoneMorningSummary : pref.phoneCloseSummary;
}
