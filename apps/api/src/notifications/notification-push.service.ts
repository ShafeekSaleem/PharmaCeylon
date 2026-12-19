import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { NotificationCategory } from "@prisma/client";
import { OWNER_DIGEST_NOTICE_PREFIX } from "@pharmaceylon/shared";
import { PrismaService } from "../prisma/prisma.service";
import { TenantTransactionContext } from "../prisma/tenant-transaction-context.service";
import { tenantTransactionStorage } from "../prisma/tenant-transaction.store";
import { safeTimeZone } from "../common/business-date.util";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { activeMemberIds } from "./notification-members";
import {
  branchChosen,
  chosenBranchIds,
  inQuietHours,
  minutesInZone,
  PUSH_CHANNELS,
  pushCategoryFor,
  pushChannelFor,
} from "./notification-push-rules";

/** Expo's push service: it hands each message to Firebase for Android phones. */
export const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
/** How often new notifications are looked for. */
export const DEFAULT_PUSH_INTERVAL_MS = 20_000;
/** A notification older than this when first seen is never pushed: it is old news. */
export const PUSH_WINDOW_MS = 30 * 60_000;
/** Notifications looked at per run. */
export const PUSH_BATCH = 300;
/** Expo takes at most 100 messages per request. */
export const EXPO_CHUNK = 100;
/** A send still marked "sending" after this long was interrupted and is tried again. */
export const PUSH_STUCK_MS = 5 * 60_000;
/** The Android channel every phone has had since pushes started; decisions go to it. */
export const PUSH_CHANNEL_ID = PUSH_CHANNELS.decisions;
/** Expo's delivery receipts for pushes it accepted. */
export const EXPO_RECEIPTS_URL = "https://exp.host/--/api/v2/push/getReceipts";
/** How often delivery receipts are read: rarely, so the database isn't woken for them often. */
export const RECEIPT_CHECK_MS = 15 * 60_000;
/** A ticket is read once Expo has had this long to hand the push to Google. */
export const RECEIPT_DELAY_MS = 15 * 60_000;
/** Expo keeps receipts for a day; a ticket older than this is dropped unread. */
export const RECEIPT_KEEP_MS = 24 * 60 * 60_000;
/** Expo reads at most 1,000 receipts per request. */
export const RECEIPT_BATCH = 1000;

/** The in-app switch for each category: nothing is pushed for a category turned off. */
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

/** An Expo push token, as `getExpoPushTokenAsync` returns it. */
const EXPO_TOKEN = /^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]{8,200}\]$/;

export function isExpoPushToken(token: unknown): token is string {
  return typeof token === "string" && token.length <= 255 && EXPO_TOKEN.test(token);
}

type PushRow = {
  id: string;
  tenantId: string;
  recipientUserId: string;
  branchId: string | null;
  category: NotificationCategory;
  requiresAction: boolean;
  dedupeKey: string;
  readAt: Date | null;
  archivedAt: Date | null;
  resolvedAt: Date | null;
  snoozedUntil: Date | null;
  pushStatus: string | null;
};

export type PushMessage = {
  to: string;
  title: string;
  body: string;
  /** Left out during quiet hours, so the alert arrives with no sound. */
  sound?: "default";
  priority: "high" | "normal";
  channelId: string;
  /** Phone phase 2: the push's buttons ("Snooze 1 h"); left out when it has none. */
  categoryId?: string;
  data: { notificationId: string };
};

type ExpoTicket = { status: "ok" | "error"; id?: string; details?: { error?: string } };
type ExpoReceipt = { status: "ok" | "error"; message?: string; details?: { error?: string } };

/**
 * The lock-screen words for a person's new notifications (owner decision D5): generic, so no
 * amount, product, customer or staff name ever shows on a locked phone. The app reads the
 * notification itself, signed in, when the push is opened.
 */
export function pushText(
  items: readonly (Pick<PushRow, "requiresAction"> & Partial<Pick<PushRow, "dedupeKey">>)[],
): {
  title: string;
  body: string;
} {
  const title = "PharmaCeylon";
  const decisions = items.filter((item) => item.requiresAction).length;
  // Phone plan Phase 3: a summary on its own says which one is ready, and nothing more.
  if (items.length === 1 && items[0].dedupeKey?.startsWith(OWNER_DIGEST_NOTICE_PREFIX)) {
    return {
      title,
      body: items[0].dedupeKey.startsWith(`${OWNER_DIGEST_NOTICE_PREFIX}morning:`)
        ? "Your morning summary is ready."
        : "Your day-close summary is ready.",
    };
  }
  if (items.length === 1) {
    return {
      title,
      body: decisions ? "Something is waiting for your decision." : "You have a new alert.",
    };
  }
  if (decisions === items.length) {
    return { title, body: `${items.length} things are waiting for your decision.` };
  }
  return { title, body: `You have ${items.length} new alerts.` };
}

/**
 * M2 #398 Phase 3 (part 2): pushes to the PharmaCeylon phone app.
 *
 * - **Phones.** The app registers its Expo push token after sign-in (`POST
 *   /notifications/devices`) and removes it at sign-out. Only phone sessions may register.
 * - **Sending.** Every 20 seconds, notifications created in the last 30 minutes that were never
 *   looked at are claimed through `notification.push_status` (so several API servers never push
 *   one twice) and grouped per person: one push per phone, with generic words (D5) and the
 *   newest notification's id. A notification is a row per person and dedupe key, so an alert the
 *   scan keeps refreshing is pushed once, as the inbox shows it once.
 * - **Skipped** when the person turned push or that category off, already read, archived,
 *   snoozed or saw it resolved, is no longer an active member, has no phone still signed in, or
 *   chose not to get pushes from that alert's branch.
 * - **Channels and quiet hours** (Phase 1): decisions, stock and other alerts go to their own
 *   Android channels, so each can sound different on the phone. During the person's quiet hours
 *   a push goes to a silent channel instead: it still arrives, with no sound or buzz.
 * - **Buttons** (phone phase 2): a push for one alert the Alerts tab could snooze (not a decision
 *   or a task notice) carries `categoryId` for "Snooze 1 h". The phone snoozes it only after the
 *   app is unlocked and signed in.
 * - **Delivery receipts** (Phase 1): every 15 minutes Expo's receipts for pushes sent at least 15
 *   minutes before are read, and a phone Google says no longer takes pushes is forgotten.
 *
 * `NOTIFICATION_PUSH_INTERVAL_MS` sets the interval; 0 turns it off. Off under Jest.
 * `EXPO_ACCESS_TOKEN` is sent when set (Expo's "enhanced security for push").
 */
@Injectable()
export class NotificationPushService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationPushService.name);
  private timer?: NodeJS.Timeout;
  private running = false;
  private receiptsReadAt = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @Optional() private readonly tenantTx?: TenantTransactionContext,
  ) {}

  /** For tests: Expo's push endpoint, swapped for a fake. */
  fetchImpl: typeof fetch = (...args) => fetch(...args);

  private inTenant<T>(tenantId: string, work: () => Promise<T>): Promise<T> {
    return this.tenantTx ? this.tenantTx.run({ tenantId }, () => work()) : work();
  }

  intervalMs(): number {
    const configured = this.config?.get<string>("NOTIFICATION_PUSH_INTERVAL_MS");
    if (configured !== undefined && configured !== "") {
      const value = Number(configured);
      return Number.isFinite(value) && value > 0 ? value : 0;
    }
    return process.env.NODE_ENV === "test" ? 0 : DEFAULT_PUSH_INTERVAL_MS;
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

  /** `POST /notifications/devices`: this phone gets this person's pushes. */
  async registerDevice(user: RequestUser, token: string, platform: string) {
    if (user.client !== "phone") {
      throw new ForbiddenException("Only the PharmaCeylon phone app receives push alerts.");
    }
    if (!isExpoPushToken(token)) throw new BadRequestException("That is not a push token.");
    const now = new Date();
    // A token belongs to one phone install. If someone else signed in on it before, the phone
    // is now this person's, so the row moves with it.
    await this.prisma.pushDevice.upsert({
      where: { token },
      create: { tenantId: user.tenantId, userId: user.userId, token, platform, lastSeenAt: now },
      update: { tenantId: user.tenantId, userId: user.userId, platform, lastSeenAt: now },
    });
    return { registered: true };
  }

  /** `DELETE /notifications/devices`: sign-out on the phone. Only the caller's own row. */
  async forgetDevice(user: RequestUser, token: string) {
    const { count } = await this.prisma.pushDevice.deleteMany({
      where: { token, tenantId: user.tenantId, userId: user.userId },
    });
    return { removed: count > 0 };
  }

  /** One pass. Never throws. */
  async run(opts: { tenantId?: string; now?: Date } = {}) {
    if (this.running) return null;
    this.running = true;
    try {
      const result = await tenantTransactionStorage.exit(() =>
        this.sendNew(opts).catch((error) => {
          this.logger.error(`Push alerts failed: ${message(error)}`);
          return null;
        }),
      );
      const now = opts.now ?? new Date();
      if (now.getTime() - this.receiptsReadAt >= RECEIPT_CHECK_MS) {
        this.receiptsReadAt = now.getTime();
        await tenantTransactionStorage.exit(() =>
          this.readReceipts(now).catch((error) => {
            this.logger.warn(`Push receipts failed: ${message(error)}`);
            return null;
          }),
        );
      }
      return result;
    } finally {
      this.running = false;
    }
  }

  async sendNew(opts: { tenantId?: string; now?: Date } = {}) {
    const now = opts.now ?? new Date();
    /*
     * tenant-scope: system-auth — interval sender across every tenant, not a request path. Each
     * row carries its tenant, and every later read and write is bound to that tenant.
     */
    const rows = await this.prisma.notification.findMany({
      where: {
        ...(opts.tenantId ? { tenantId: opts.tenantId } : {}),
        createdAt: { gte: new Date(now.getTime() - PUSH_WINDOW_MS) },
        OR: [
          { pushStatus: null },
          { pushStatus: "sending", pushedAt: { lt: new Date(now.getTime() - PUSH_STUCK_MS) } },
        ],
      },
      orderBy: { createdAt: "asc" },
      take: PUSH_BATCH,
      select: {
        id: true,
        tenantId: true,
        recipientUserId: true,
        branchId: true,
        category: true,
        requiresAction: true,
        dedupeKey: true,
        readAt: true,
        archivedAt: true,
        resolvedAt: true,
        snoozedUntil: true,
        pushStatus: true,
      },
    });

    const result = { sent: 0, skipped: 0, failed: 0 };
    const byPerson = new Map<string, PushRow[]>();
    for (const row of rows) {
      // Claim it in the state it was read in, so a second API server leaves it alone.
      const claimed = await this.prisma.notification.updateMany({
        where: { id: row.id, tenantId: row.tenantId, pushStatus: row.pushStatus },
        data: { pushStatus: "sending", pushedAt: now },
      });
      if (claimed.count !== 1) continue;
      const key = `${row.tenantId}:${row.recipientUserId}`;
      byPerson.set(key, [...(byPerson.get(key) ?? []), row]);
    }

    for (const items of byPerson.values()) {
      const { tenantId } = items[0];
      try {
        await this.inTenant(tenantId, () => this.sendTo(items, now, result));
      } catch (error) {
        this.logger.warn(`Push for a user failed: ${message(error)}`);
        await this.mark(
          tenantId,
          items.map((item) => item.id),
          "failed",
        ).catch(() => undefined);
        result.failed += items.length;
      }
    }
    return result;
  }

  private async sendTo(
    items: PushRow[],
    now: Date,
    result: { sent: number; skipped: number; failed: number },
  ) {
    const { tenantId, recipientUserId } = items[0];
    const [members, preferences, devices, phoneSessions, tenant] = await Promise.all([
      activeMemberIds(this.prisma, tenantId, [recipientUserId]),
      this.prisma.notificationPreference.findUnique({
        where: { tenantId_userId: { tenantId, userId: recipientUserId } },
      }),
      this.prisma.pushDevice.findMany({
        where: { tenantId, userId: recipientUserId },
        select: { token: true },
      }),
      // A phone still signed in: signing out everywhere, or the session lapsing, stops pushes.
      this.prisma.session.count({
        where: {
          tenantId,
          userId: recipientUserId,
          client: "phone",
          revokedAt: null,
          expiresAt: { gt: now },
        },
      }),
      // Quiet hours are in pharmacy time.
      this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { timezone: true } }),
    ]);
    const prefs = preferences as Record<string, unknown> | null;
    const pushOn = prefs?.pushEnabled !== false;
    const reachable =
      members.has(recipientUserId) && pushOn && devices.length > 0 && phoneSessions > 0;
    const branches = chosenBranchIds(prefs?.pushBranchIds);

    const send: PushRow[] = [];
    const skip: string[] = [];
    for (const item of items) {
      const stillOpen =
        !item.readAt &&
        !item.archivedAt &&
        !item.resolvedAt &&
        !(item.snoozedUntil && item.snoozedUntil > now);
      const inAppOn = prefs?.[IN_APP_SWITCH[item.category]] !== false;
      const fromChosenBranch = branchChosen(branches, item.branchId);
      if (reachable && stillOpen && inAppOn && fromChosenBranch) send.push(item);
      else skip.push(item.id);
    }
    if (skip.length) {
      await this.mark(tenantId, skip, "skipped");
      result.skipped += skip.length;
    }
    if (!send.length) return;

    const { title, body } = pushText(send);
    const newest = send[send.length - 1];
    const quiet = inQuietHours(
      prefs?.pushQuietFrom,
      prefs?.pushQuietTo,
      minutesInZone(safeTimeZone(tenant?.timezone), now),
    );
    const categoryId = pushCategoryFor(send);
    const messages: PushMessage[] = devices.map(({ token }) => ({
      to: token,
      title,
      body,
      ...(quiet ? {} : { sound: "default" as const }),
      priority: quiet ? "normal" : "high",
      channelId: quiet ? PUSH_CHANNELS.quiet : pushChannelFor(send),
      ...(categoryId ? { categoryId } : {}),
      data: { notificationId: newest.id },
    }));
    const delivered = await this.deliver(tenantId, messages);
    const ids = send.map((item) => item.id);
    if (delivered) {
      await this.mark(tenantId, ids, "sent", now);
      result.sent += ids.length;
    } else {
      await this.mark(tenantId, ids, "failed");
      result.failed += ids.length;
    }
  }

  /**
   * Sends to Expo. True when at least one phone took it. Phones Expo says no longer take pushes
   * (the app was removed, or the token changed) are forgotten.
   */
  async deliver(tenantId: string, messages: PushMessage[]): Promise<boolean> {
    const accessToken = this.config?.get<string>("EXPO_ACCESS_TOKEN");
    let anyOk = false;
    const gone: string[] = [];
    const tickets: { id: string; tenantId: string; token: string }[] = [];
    for (let i = 0; i < messages.length; i += EXPO_CHUNK) {
      const chunk = messages.slice(i, i + EXPO_CHUNK);
      try {
        const response = await this.fetchImpl(EXPO_PUSH_URL, {
          method: "POST",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
            ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
          },
          body: JSON.stringify(chunk),
        });
        if (!response.ok) {
          this.logger.warn(`Expo push refused a batch (HTTP ${response.status}).`);
          continue;
        }
        const json = (await response.json()) as { data?: ExpoTicket[] };
        (json.data ?? []).forEach((ticket, index) => {
          if (ticket.status === "ok") {
            anyOk = true;
            if (typeof ticket.id === "string" && ticket.id.length <= 64) {
              tickets.push({ id: ticket.id, tenantId, token: chunk[index].to });
            }
          } else if (ticket.details?.error === "DeviceNotRegistered") gone.push(chunk[index].to);
        });
      } catch (error) {
        this.logger.warn(`Expo push could not be reached: ${message(error)}`);
      }
    }
    if (gone.length) {
      await this.prisma.pushDevice.deleteMany({ where: { tenantId, token: { in: gone } } });
    }
    if (tickets.length) {
      // Only for the receipt read later; a failure here never undoes the send.
      await this.prisma.pushTicket
        .createMany({ data: tickets, skipDuplicates: true })
        .catch((error) => this.logger.warn(`Push tickets not kept: ${message(error)}`));
    }
    return anyOk;
  }

  /**
   * Phase 1: reads Expo's delivery receipts for pushes sent at least 15 minutes ago. A phone Google
   * says no longer takes pushes (the app was removed, or its token changed) is forgotten, and
   * other failures are logged. Read tickets are dropped; tickets Expo has no receipt for yet stay
   * until they are a day old. Never throws.
   */
  async readReceipts(now: Date = new Date()) {
    /*
     * tenant-scope: system-auth — interval reader across every tenant, not a request path. Each
     * ticket carries its tenant, and every later write is bound to that tenant.
     */
    const tickets = await this.prisma.pushTicket.findMany({
      where: { createdAt: { lte: new Date(now.getTime() - RECEIPT_DELAY_MS) } },
      orderBy: { createdAt: "asc" },
      take: RECEIPT_BATCH,
      select: { id: true, tenantId: true, token: true, createdAt: true },
    });
    const result = { read: 0, gone: 0, failed: 0 };
    if (!tickets.length) return result;

    const accessToken = this.config?.get<string>("EXPO_ACCESS_TOKEN");
    let receipts: Record<string, ExpoReceipt> = {};
    try {
      const response = await this.fetchImpl(EXPO_RECEIPTS_URL, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({ ids: tickets.map((ticket) => ticket.id) }),
      });
      if (response.ok) {
        const json = (await response.json()) as { data?: Record<string, ExpoReceipt> };
        receipts = json.data ?? {};
      } else {
        this.logger.warn(`Expo refused the receipts request (HTTP ${response.status}).`);
      }
    } catch (error) {
      this.logger.warn(`Expo receipts could not be reached: ${message(error)}`);
    }

    // Per tenant: tickets done with, and phones to forget.
    const done = new Map<string, string[]>();
    const gone = new Map<string, Set<string>>();
    const oldest = now.getTime() - RECEIPT_KEEP_MS;
    for (const ticket of tickets) {
      const receipt = receipts[ticket.id];
      if (!receipt && ticket.createdAt.getTime() > oldest) continue;
      done.set(ticket.tenantId, [...(done.get(ticket.tenantId) ?? []), ticket.id]);
      if (!receipt) continue;
      result.read += 1;
      if (receipt.status === "ok") continue;
      if (receipt.details?.error === "DeviceNotRegistered") {
        const tokens = gone.get(ticket.tenantId) ?? new Set<string>();
        tokens.add(ticket.token);
        gone.set(ticket.tenantId, tokens);
        result.gone += 1;
      } else {
        result.failed += 1;
        this.logger.warn(
          `A push was not delivered: ${receipt.details?.error ?? receipt.message ?? "unknown"}`,
        );
      }
    }
    for (const [tenantId, tokens] of gone) {
      await this.prisma.pushDevice.deleteMany({ where: { tenantId, token: { in: [...tokens] } } });
    }
    for (const [tenantId, ids] of done) {
      await this.prisma.pushTicket.deleteMany({ where: { tenantId, id: { in: ids } } });
    }
    return result;
  }

  private async mark(tenantId: string, ids: string[], status: string, pushedAt?: Date) {
    await this.prisma.notification.updateMany({
      where: { tenantId, id: { in: ids } },
      data: { pushStatus: status, ...(pushedAt ? { pushedAt } : {}) },
    });
  }
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
