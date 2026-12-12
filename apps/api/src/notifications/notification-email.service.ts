import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { NotificationCategory, RoleName, SaleStatus } from "@prisma/client";
import {
  addDays,
  businessDateKey,
  dateKeyToUtc,
  safeTimeZone,
  startOfBusinessDay,
} from "../common/business-date.util";
import { emailConfigProblem } from "../email/email-config";
import { publicWebUrl, sendEmail, type OutgoingEmail } from "../email/send-email";
import { PrismaService } from "../prisma/prisma.service";
import { TenantTransactionContext } from "../prisma/tenant-transaction-context.service";
import { tenantTransactionStorage } from "../prisma/tenant-transaction.store";
import { AccessService } from "../security/access.service";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import {
  criticalEmail,
  digestEmail,
  type DigestBranchFigures,
  type DigestWaiting,
  type EmailItem,
} from "./notification-email-content";
import { effectiveEmailCategories, isOwner } from "./notification-email-prefs";
import { activeMemberIds } from "./notification-members";

/** How often new critical notifications and due summaries are looked for. */
export const DEFAULT_EMAIL_INTERVAL_MS = 60_000;
/** A critical notification older than this when first seen is never emailed (it was seen in
 *  the app long ago, or the sender was off). */
export const CRITICAL_EMAIL_WINDOW_MS = 2 * 60 * 60_000;
/** Notifications looked at per run. */
export const CRITICAL_EMAIL_BATCH = 300;
/** How long a notification must stay critical and unread before it is emailed, so someone
 *  already in the app isn't emailed about what they are looking at (N1 review). */
export const DEFAULT_CRITICAL_EMAIL_GRACE_MS = 10 * 60_000;
/** Sends tried per notification before it is left as failed. */
export const CRITICAL_EMAIL_MAX_ATTEMPTS = 3;
/** A failed send is tried again after this long. */
export const CRITICAL_EMAIL_RETRY_MS = 5 * 60_000;
/** A send still marked "sending" after this long was interrupted (the API stopped) and is retried. */
export const CRITICAL_EMAIL_STUCK_MS = 10 * 60_000;

/** The in-app switch for each category: an email never goes out for a category turned off. */
const IN_APP_SWITCH: Record<NotificationCategory, string> = {
  inventory: "inventoryEnabled",
  expiry: "expiryEnabled",
  purchasing: "purchasingEnabled",
  transfers: "transfersEnabled",
  stocktakes: "stocktakesEnabled",
  sales: "salesEnabled",
  compliance: "complianceEnabled",
  system: "systemEnabled",
};

type CriticalRow = {
  id: string;
  tenantId: string;
  recipientUserId: string;
  category: NotificationCategory;
  title: string;
  message: string | null;
  actionHref: string | null;
  readAt: Date | null;
  archivedAt: Date | null;
  resolvedAt: Date | null;
  snoozedUntil: Date | null;
  emailStatus: string | null;
  emailAttempts: number;
  branch: { name: string } | null;
};

type Recipient = {
  user: RequestUser;
  fullName: string;
  isActive: boolean;
  pharmacyName: string;
  timeZone: string;
  preferences: Record<string, unknown> | null;
};

/**
 * N1 #391 (D3, PR 6): the email side of notifications.
 *
 * - **Critical emails.** Every minute, new critical notifications are grouped per person and
 *   sent as one email, if that person has email on for the category (owners have every
 *   category by default, everyone else none) and has not already read, dismissed, snoozed or
 *   seen it resolved. Each notification is claimed through `notification.email_status`, so
 *   several API servers never send it twice.
 * - **Daily summary.** At 20:00 (or 07:00 the next morning) pharmacy time, for people who
 *   asked for it: the day's sales and refunds at branches where they may see reports, and what
 *   is still waiting for them. Claimed through `notification_digest`, once per person per day.
 *
 * Delivery goes through `sendEmail`, so `EMAIL_DELIVERY_MODE=console` only logs.
 * `NOTIFICATION_EMAIL_INTERVAL_MS` sets the interval; 0 turns it off. Off under Jest.
 */
@Injectable()
export class NotificationEmailService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationEmailService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly access: AccessService,
    @Optional() private readonly tenantTx?: TenantTransactionContext,
  ) {}

  /** Runs one pharmacy's reads and writes in its tenant transaction (plain calls in unit tests). */
  private inTenant<T>(tenantId: string, work: () => Promise<T>): Promise<T> {
    return this.tenantTx ? this.tenantTx.run({ tenantId }, () => work()) : work();
  }

  intervalMs(): number {
    const configured = this.config?.get<string>("NOTIFICATION_EMAIL_INTERVAL_MS");
    if (configured !== undefined && configured !== "") {
      const value = Number(configured);
      return Number.isFinite(value) && value > 0 ? value : 0;
    }
    return process.env.NODE_ENV === "test" ? 0 : DEFAULT_EMAIL_INTERVAL_MS;
  }

  onModuleInit(): void {
    if (typeof this.prisma?.notification?.findMany !== "function") return;
    const interval = this.intervalMs();
    if (!interval) return;
    this.timer = setInterval(() => void this.run(), interval);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  graceMs(): number {
    const configured = this.config?.get<string>("NOTIFICATION_EMAIL_GRACE_MS");
    if (configured !== undefined && configured !== "") {
      const value = Number(configured);
      if (Number.isFinite(value) && value >= 0) return value;
    }
    return DEFAULT_CRITICAL_EMAIL_GRACE_MS;
  }

  private lastConfigWarning = 0;

  /** One pass of both jobs. Never throws. Idle while email can't be sent from here. */
  async run(opts: { tenantId?: string; now?: Date } = {}) {
    if (this.running) return null;
    const problem = emailConfigProblem(this.config);
    if (problem) {
      // Leave everything unclaimed, so it goes out once email is configured (within its window).
      if (Date.now() - this.lastConfigWarning > 60 * 60_000) {
        this.lastConfigWarning = Date.now();
        this.logger.error(`Notification emails are paused: ${problem}.`);
      }
      return null;
    }
    this.running = true;
    try {
      return await tenantTransactionStorage.exit(async () => {
        const critical = await this.sendCritical(opts).catch((error) => {
          this.logger.error(`Critical notification emails failed: ${message(error)}`);
          return null;
        });
        const digests = await this.sendDigests(opts).catch((error) => {
          this.logger.error(`Daily summaries failed: ${message(error)}`);
          return null;
        });
        return { critical, digests };
      });
    } finally {
      this.running = false;
    }
  }

  /** Emails new critical notifications. Returns how many notifications were sent, skipped and
   *  failed. `tenantId` narrows it to one pharmacy (tests). */
  async sendCritical(opts: { tenantId?: string; now?: Date } = {}) {
    const now = opts.now ?? new Date();
    /*
     * tenant-scope: system-auth — interval sender across every tenant, not a request path. Each
     * row carries its tenant, and every later read and write is bound to that tenant.
     */
    const rows = await this.prisma.notification.findMany({
      where: {
        ...(opts.tenantId ? { tenantId: opts.tenantId } : {}),
        severity: "critical",
        // Critical for at least the grace period, and not so long that it is old news.
        criticalSince: {
          gte: new Date(now.getTime() - CRITICAL_EMAIL_WINDOW_MS),
          lte: new Date(now.getTime() - this.graceMs()),
        },
        OR: [
          { emailStatus: null },
          // Interrupted mid-send (the API stopped): try again.
          { emailStatus: "sending", emailedAt: { lt: new Date(now.getTime() - CRITICAL_EMAIL_STUCK_MS) } },
          // Failed: a few more tries, spaced out.
          {
            emailStatus: "failed",
            emailAttempts: { lt: CRITICAL_EMAIL_MAX_ATTEMPTS },
            emailedAt: { lt: new Date(now.getTime() - CRITICAL_EMAIL_RETRY_MS) },
          },
        ],
      },
      orderBy: { criticalSince: "asc" },
      take: CRITICAL_EMAIL_BATCH,
      select: {
        id: true,
        tenantId: true,
        recipientUserId: true,
        category: true,
        title: true,
        message: true,
        actionHref: true,
        readAt: true,
        archivedAt: true,
        resolvedAt: true,
        snoozedUntil: true,
        emailStatus: true,
        emailAttempts: true,
        branch: { select: { name: true } },
      },
    });

    const result = { sent: 0, skipped: 0, failed: 0 };
    const byPerson = new Map<string, CriticalRow[]>();
    for (const row of rows) {
      // Claim it in the state it was read in, so a second API server leaves it alone.
      const claimed = await this.prisma.notification.updateMany({
        where: {
          id: row.id,
          tenantId: row.tenantId,
          emailStatus: row.emailStatus,
          emailAttempts: row.emailAttempts,
        },
        data: { emailStatus: "sending", emailedAt: now, emailAttempts: { increment: 1 } },
      });
      if (claimed.count !== 1) continue;
      const key = `${row.tenantId}:${row.recipientUserId}`;
      byPerson.set(key, [...(byPerson.get(key) ?? []), row]);
    }

    for (const items of byPerson.values()) {
      const { tenantId } = items[0];
      try {
        // N1 review S6: each person's emails in their pharmacy's own tenant transaction.
        await this.inTenant(tenantId, () => this.sendCriticalTo(items, now, result));
      } catch (error) {
        this.logger.warn(`Critical email for a user failed: ${message(error)}`);
      }
    }
    return result;
  }

  private async sendCriticalTo(
    items: CriticalRow[],
    now: Date,
    result: { sent: number; skipped: number; failed: number },
  ) {
    const { tenantId, recipientUserId } = items[0];
    const recipient = await this.recipient(tenantId, recipientUserId);
    const wanted = recipient
      ? effectiveEmailCategories(
          recipient.preferences?.emailCategories as never,
          isOwner(recipient.user.branchRoles),
        )
      : [];
    const send: typeof items = [];
    const skip: string[] = [];
    for (const item of items) {
      const stillOpen =
        !item.readAt &&
        !item.archivedAt &&
        !item.resolvedAt &&
        !(item.snoozedUntil && item.snoozedUntil > now);
      const inAppOn = recipient?.preferences?.[IN_APP_SWITCH[item.category]] !== false;
      if (recipient?.isActive && stillOpen && inAppOn && wanted.includes(item.category)) {
        send.push(item);
      } else {
        skip.push(item.id);
      }
    }
    if (skip.length) {
      await this.mark(tenantId, skip, "skipped");
      result.skipped += skip.length;
    }
    if (!send.length || !recipient) return;
    const email = criticalEmail({
      to: recipient.user.email,
      fullName: recipient.fullName,
      pharmacyName: recipient.pharmacyName,
      items: send.map(toEmailItem),
      webUrl: publicWebUrl(this.config),
    });
    const ids = send.map((item) => item.id);
    if (await this.deliver(email)) {
      await this.mark(tenantId, ids, "sent", now);
      result.sent += ids.length;
    } else {
      await this.mark(tenantId, ids, "failed");
      result.failed += ids.length;
    }
  }

  /** Sends the daily summaries that are due. Returns how many were sent and failed. */
  async sendDigests(opts: { tenantId?: string; now?: Date } = {}) {
    const now = opts.now ?? new Date();
    /*
     * tenant-scope: system-auth — interval sender across every tenant, not a request path. Each
     * preference row carries its tenant, and every later read and write is bound to it.
     */
    const wanting = await this.prisma.notificationPreference.findMany({
      where: {
        ...(opts.tenantId ? { tenantId: opts.tenantId } : {}),
        emailDigestEnabled: true,
        user: { isActive: true },
        tenant: { isActive: true },
      },
      select: {
        tenantId: true,
        userId: true,
        emailDigestTime: true,
        emailDigestFrequency: true,
        tenant: { select: { timezone: true } },
      },
    });

    // Deactivated members (membership off, roles kept) get no summary.
    const active = new Map<string, Set<string>>();
    for (const tenantId of new Set(wanting.map((pref) => pref.tenantId))) {
      active.set(
        tenantId,
        await activeMemberIds(
          this.prisma,
          tenantId,
          wanting.filter((pref) => pref.tenantId === tenantId).map((pref) => pref.userId),
        ),
      );
    }

    const result = { sent: 0, failed: 0 };
    for (const pref of wanting) {
      if (!active.get(pref.tenantId)?.has(pref.userId)) continue;
      const weekly = pref.emailDigestFrequency === "weekly";
      const covered = weekly
        ? digestWeekDue(pref.tenant.timezone, now)
        : digestDayDue(pref.tenant.timezone, pref.emailDigestTime, now);
      if (!covered) continue;
      const claimed = await this.prisma.notificationDigest.createMany({
        data: [{ tenantId: pref.tenantId, userId: pref.userId, digestDate: covered }],
        skipDuplicates: true,
      });
      if (claimed.count !== 1) continue;

      let ok = false;
      try {
        // N1 review S6: inside the pharmacy's own tenant transaction, as row security expects.
        const email = await this.inTenant(pref.tenantId, () =>
          this.buildDigest(pref.tenantId, pref.userId, covered, now),
        );
        ok = email ? await this.deliver(email) : false;
      } catch (error) {
        this.logger.warn(`Couldn't build the summary for user ${pref.userId}: ${message(error)}`);
      }
      await this.prisma.notificationDigest.updateMany({
        where: { tenantId: pref.tenantId, userId: pref.userId, digestDate: covered },
        data: { status: ok ? "sent" : "failed" },
      });
      if (ok) result.sent += 1;
      else result.failed += 1;
    }
    return result;
  }

  /** The summary email for one person and one pharmacy day, or null if they can't get one. */
  async buildDigest(
    tenantId: string,
    userId: string,
    dayKey: string,
    now: Date,
  ): Promise<OutgoingEmail | null> {
    const recipient = await this.recipient(tenantId, userId);
    if (!recipient || !recipient.isActive) return null;
    const zone = recipient.timeZone;
    // "w2026-12-07" is the week starting that Monday; a plain date is one day.
    const weekly = dayKey.startsWith("w");
    const firstKey = weekly ? dayKey.slice(1) : dayKey;
    const from = startOfBusinessDay(zone, firstKey);
    const to = startOfBusinessDay(zone, weekly ? shiftKey(firstKey, 7) : nextKey(firstKey));

    const branchIds = [...new Set(recipient.user.branchRoles.map((entry) => entry.branchId))];
    const branches = await this.prisma.branch.findMany({
      where: { tenantId, id: { in: branchIds }, isActive: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    });

    const figures: DigestBranchFigures[] = [];
    for (const branch of branches) {
      const access = await this.access.resolve(recipient.user, branch.id);
      if (!access.has("reports.view")) continue;
      const [sales, refunds] = await Promise.all([
        this.prisma.sale.aggregate({
          where: {
            tenantId,
            branchId: branch.id,
            status: { not: SaleStatus.voided },
            soldAt: { gte: from, lt: to },
          },
          _count: { _all: true },
          _sum: { grandTotal: true },
        }),
        this.prisma.saleRefundRequest.aggregate({
          where: {
            tenantId,
            branchId: branch.id,
            status: "executed",
            executedAt: { gte: from, lt: to },
          },
          _count: { _all: true },
          _sum: { amount: true },
        }),
      ]);
      figures.push({
        branchName: branch.name,
        salesCount: sales._count._all,
        salesTotal: Number(sales._sum.grandTotal ?? 0),
        refundsCount: refunds._count._all,
        refundsTotal: Number(refunds._sum.amount ?? 0),
      });
    }

    const open = await this.prisma.notification.findMany({
      where: {
        tenantId,
        recipientUserId: userId,
        archivedAt: null,
        resolvedAt: null,
        OR: [{ snoozedUntil: null }, { snoozedUntil: { lte: now } }],
        AND: [{ OR: [{ readAt: null }, { requiresAction: true }] }],
      },
      orderBy: [{ requiresAction: "desc" }, { createdAt: "desc" }],
      take: 200,
      select: {
        category: true,
        severity: true,
        title: true,
        message: true,
        actionHref: true,
        requiresAction: true,
        branch: { select: { name: true } },
      },
    });
    const counts = new Map<NotificationCategory, number>();
    for (const row of open) counts.set(row.category, (counts.get(row.category) ?? 0) + 1);
    const waiting: DigestWaiting[] = [...counts.entries()]
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count);
    const severityRank = { critical: 0, warning: 1, info: 2 } as const;
    const topItems = [...open]
      .sort(
        (a, b) =>
          Number(b.requiresAction) - Number(a.requiresAction) ||
          severityRank[a.severity] - severityRank[b.severity],
      )
      .slice(0, 8)
      .map(toEmailItem);

    return digestEmail({
      to: recipient.user.email,
      fullName: recipient.fullName,
      pharmacyName: recipient.pharmacyName,
      dayLabel: weekly ? `the week of ${dayLabel(firstKey)}` : dayLabel(firstKey),
      weekly,
      figures,
      waiting,
      topItems,
      webUrl: publicWebUrl(this.config),
    });
  }

  private async recipient(tenantId: string, userId: string): Promise<Recipient | null> {
    const [user, roles, preferences, tenant, membership] = await Promise.all([
      this.prisma.appUser.findFirst({
        where: { id: userId },
        select: { id: true, email: true, fullName: true, isActive: true },
      }),
      this.prisma.userBranchRole.findMany({
        where: { tenantId, userId, branch: { isActive: true } },
        select: { branchId: true, role: true, roleId: true },
      }),
      this.prisma.notificationPreference.findUnique({
        where: { tenantId_userId: { tenantId, userId } },
      }),
      this.prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { displayName: true, timezone: true, isActive: true },
      }),
      // Users › Deactivate switches off the membership, not the account or its roles.
      this.prisma.tenantMembership.findUnique({
        where: { tenantId_userId: { tenantId, userId } },
        select: { isActive: true },
      }),
    ]);
    if (!user || !tenant || roles.length === 0) return null;
    return {
      user: {
        userId: user.id,
        tenantId,
        email: user.email,
        fullName: user.fullName,
        branchRoles: roles.map((role) => ({
          branchId: role.branchId,
          role: role.role as RoleName,
          roleId: role.roleId,
        })),
        authMethod: "bearer",
      },
      fullName: user.fullName,
      isActive: user.isActive && tenant.isActive && membership?.isActive === true,
      pharmacyName: tenant.displayName,
      timeZone: safeTimeZone(tenant.timezone),
      preferences: preferences as Record<string, unknown> | null,
    };
  }

  private async mark(tenantId: string, ids: string[], status: string, emailedAt?: Date) {
    await this.prisma.notification.updateMany({
      where: { tenantId, id: { in: ids } },
      data: { emailStatus: status, ...(emailedAt ? { emailedAt } : {}) },
    });
  }

  private async deliver(email: OutgoingEmail): Promise<boolean> {
    try {
      await sendEmail(this.config, this.logger, email);
      return true;
    } catch (error) {
      this.logger.warn(`${email.label} email to a user failed: ${message(error)}`);
      return false;
    }
  }
}

function toEmailItem(row: {
  title: string;
  message: string | null;
  actionHref: string | null;
  branch: { name: string } | null;
}): EmailItem {
  return {
    title: row.title,
    message: row.message ?? "",
    actionHref: row.actionHref,
    branchName: row.branch?.name ?? null,
  };
}

function nextKey(key: string): string {
  return addDays(dateKeyToUtc(key), 1).toISOString().slice(0, 10);
}

function shiftKey(key: string, days: number): string {
  return addDays(dateKeyToUtc(key), days).toISOString().slice(0, 10);
}

/**
 * The week whose summary is due now, or null: on Monday from 07:00 pharmacy time, the Monday to
 * Sunday just ended, keyed "w<that Monday>". Stays due for the rest of Monday.
 */
export function digestWeekDue(timeZone: string, now: Date): string | null {
  const zone = safeTimeZone(timeZone);
  const today = businessDateKey(zone, now);
  if (dateKeyToUtc(today).getUTCDay() !== 1) return null;
  const minutes = (now.getTime() - startOfBusinessDay(zone, today).getTime()) / 60_000;
  return minutes >= 7 * 60 ? `w${shiftKey(today, -7)}` : null;
}

function previousKey(key: string): string {
  return addDays(dateKeyToUtc(key), -1).toISOString().slice(0, 10);
}

/**
 * The pharmacy day whose summary is due now, or null. "20:00" sends that evening for the same
 * day; "07:00" sends the next morning for the day before. Once due it stays due for the rest of
 * the day, so a server that was down at the hour still sends it later.
 */
export function digestDayDue(timeZone: string, time: string, now: Date): string | null {
  const zone = safeTimeZone(timeZone);
  const today = businessDateKey(zone, now);
  const minutes = (now.getTime() - startOfBusinessDay(zone, today).getTime()) / 60_000;
  if (time === "07:00") return minutes >= 7 * 60 ? previousKey(today) : null;
  return minutes >= 20 * 60 ? today : null;
}

function dayLabel(key: string): string {
  return dateKeyToUtc(key).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
