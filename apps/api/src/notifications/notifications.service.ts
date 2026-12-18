import { randomUUID } from "crypto";
import { Injectable, NotFoundException, Optional } from "@nestjs/common";
import {
  NotificationCategory,
  NotificationPreference,
  NotificationSeverity,
  Prisma,
  RoleName,
} from "@prisma/client";
import {
  SALES_RECOVERY_DAILY_WORK_KINDS,
  alertThresholdMinutes,
  type CounterAlertType,
  type DailyWorkItem,
  type DailyWorkKind,
  type WorkCategory,
} from "@pharmaceylon/shared";
import { approvedWaitingKinds } from "../dashboard/daily-work-kinds";
import {
  DEFAULT_DECISION_ALERT_HOURS,
  DEFAULT_DECISION_RAISE_HOURS,
} from "../dashboard/daily-work-priority-rules";
import { DailyWorkService } from "../dashboard/daily-work.service";
import { PrismaService } from "../prisma/prisma.service";
import { StockReadService } from "../inventory/stock/stock-read.service";
import { businessDateKey, dateKeyToUtc, safeTimeZone } from "../common/business-date.util";
import { POS_ROLLOUT_SELECT, resolvePosRollout } from "../tenant/pos-rollout";
import {
  counterAlertRecipients,
  counterAlertRule,
} from "./counter-alert-recipients";
import {
  counterTelemetryAlerts,
  type CounterTelemetryAlert,
  type CounterTelemetryFacts,
} from "./counter-telemetry-alerts";
import {
  journalStatusQuery,
  journalSyncViews,
  type JournalStatusRow,
} from "../terminals/journal/counter-journal-status";
import { incidentNotesWhere } from "../terminals/support-queue-predicates";
import { PERMISSION_KEYS } from "../security/permission-catalog";
import { PermissionsService } from "../security/permissions.service";
import { RequestUser } from "../security/interfaces/authenticated-request.interface";
import {
  ListNotificationsDto,
  type NotificationTaskFilter,
  UnreadCountDto,
} from "./dto/list-notifications.dto";
import { notificationActions } from "./notification-actions";
import { phoneWords } from "./notification-phone-words";
import { UpdateNotificationPreferencesDto } from "./dto/update-notification-preferences.dto";
import { effectiveEmailCategories, isOwner } from "./notification-email-prefs";
import { activeMemberIds } from "./notification-members";

const OPERATIONAL_SOURCE = "operational_scan";
const MAX_ACTION_ITEMS = 25;
/** Separate scan from legacy work notifications so recovery rows cannot displace them in the 25-slot window. */
export const SALES_RECOVERY_NOTIFICATION_CAP = 25;

export type AdminNotificationInput = {
  severity?: NotificationSeverity;
  title: string;
  message?: string;
  actionLabel?: string;
  actionHref?: string;
  entityType?: string;
  entityId?: string;
  requiresAction?: boolean;
  /**
   * A stable name for the event, such as `held_delivery:<id>:approved`. The same event reaching
   * a person twice (a retried request, a double click that slipped past the caller's own guard)
   * then lands once. Leave it out for events that can genuinely repeat.
   */
  eventKey?: string;
  /** Extra facts for the apps, such as `{ kind, where, itemId }` on a task notice (phone Work). */
  metadata?: Prisma.InputJsonValue;
};

type Preferences = NotificationPreference;

/** The preference switch for each category: every alert, event or condition, honours it. */
export const PREFERENCE_FIELD: Record<
  NotificationCategory,
  keyof Pick<
    NotificationPreference,
    | "inventoryEnabled"
    | "expiryEnabled"
    | "purchasingEnabled"
    | "transfersEnabled"
    | "stocktakesEnabled"
    | "salesEnabled"
    | "complianceEnabled"
    | "systemEnabled"
  >
> = {
  inventory: "inventoryEnabled",
  expiry: "expiryEnabled",
  purchasing: "purchasingEnabled",
  transfers: "transfersEnabled",
  stocktakes: "stocktakesEnabled",
  sales: "salesEnabled",
  compliance: "complianceEnabled",
  system: "systemEnabled",
};

/** Condition alerts for one person at one branch are rebuilt at most this often. */
export const OPERATIONAL_REFRESH_MS = 20_000;

/** Rows not hidden by a snooze that is still running. */
export function notSnoozed(now = new Date()): Prisma.NotificationWhereInput {
  return { AND: [{ OR: [{ snoozedUntil: null }, { snoozedUntil: { lte: now } }] }] };
}

/**
 * Notices that stand for a Daily work task carry `operational:<branch>:work:<item>:<kind>`, and
 * the "New task" notice sent with an assignment carries `event:work-assigned:<item>:<time>`.
 * The phone lists those tasks on Work, so its Alerts tab asks with `tasks=exclude`.
 */
export function withoutTaskNotices(
  tasks: NotificationTaskFilter | undefined,
): Prisma.NotificationWhereInput {
  return tasks === "exclude"
    ? {
        NOT: [
          { dedupeKey: { contains: ":work:" } },
          { dedupeKey: { contains: WORK_ASSIGNED_MARK } },
        ],
      }
    : {};
}

const WORK_ASSIGNED_MARK = ":work-assigned:";

/** The event key of a "New task" notice: the task and when it was assigned. */
export function workAssignedEventKey(itemId: string, assignedAt: string | Date): string {
  const at = typeof assignedAt === "string" ? assignedAt : assignedAt.toISOString();
  return `work-assigned:${itemId}:${at}`;
}

/** The stored key of an event notification: stable when the caller names the event. */
/**
 * Which branches' notifications a look covers: the chosen branch (plus pharmacy-wide ones), or
 * with no branch chosen, every branch the person still works at. Notices left at a branch they
 * lost access to stay out of sight until the scan closes them.
 */
export function branchScope(
  branchId: string | undefined,
  branchIds?: readonly string[],
): Prisma.NotificationWhereInput {
  if (branchId) return { OR: [{ branchId }, { branchId: null }] };
  if (!branchIds) return {};
  return { OR: [{ branchId: null }, { branchId: { in: [...new Set(branchIds)] } }] };
}

const branchIdsOf = (user: Pick<RequestUser, "branchRoles">) =>
  (user.branchRoles ?? []).map((entry) => entry.branchId);

export function eventDedupeKey(eventKey?: string): string {
  return eventKey ? `event:${eventKey}` : randomUUID();
}

const ESCALATION_PREFIX = "event:escalation:";

/** The event key of an escalation notice: the task's stage and id, and when it was raised. */
export function escalationEventKey(kind: string, itemId: string, at = Date.now()): string {
  return `escalation:${kind}:${itemId}:${at}`;
}

/** The task an escalation notice is about, from its stored key, or null for other notices. */
export function escalationTask(dedupeKey: string): { kind: string; itemId: string } | null {
  if (!dedupeKey.startsWith(ESCALATION_PREFIX)) return null;
  const rest = dedupeKey.slice(ESCALATION_PREFIX.length);
  const firstColon = rest.indexOf(":");
  const lastColon = rest.lastIndexOf(":");
  if (firstColon <= 0 || lastColon <= firstColon) return null;
  return { kind: rest.slice(0, firstColon), itemId: rest.slice(firstColon + 1, lastColon) };
}

/** Branch-wide alert results shared by everyone at a branch during one scan. */
export type BranchFactsCache = Map<string, Promise<DesiredNotification[]>>;
/** An out-of-stock product that sold at the branch this recently makes low stock critical. */
export const LOW_STOCK_SELLING_WINDOW_MS = 30 * 24 * 60 * 60_000;
/** Products named in the low stock message. */
const LOW_STOCK_NAMED = 3;

/** "Fallback ending" (W7 counter alert `fallback_changed`) is raised this long before the end. */
const FALLBACK_ENDING_NOTICE_MS = 2 * 3_600_000;
/** Counter alert types raised from telemetry by the operational scan (`counterTelemetryAlerts`). */
const COUNTER_TELEMETRY_TYPES: readonly CounterAlertType[] = [
  "counter_offline",
  "permission_expiring",
  "snapshot_stale",
  "sync_failed",
  "discrepancy_opened",
  "incident_note",
];

/** Daily-work categories that notify, and the preference that switches each off. */
const WORK_NOTIFICATION: Record<
  WorkCategory,
  { category: NotificationCategory; enabled: keyof Preferences }
> = {
  purchasing: { category: NotificationCategory.purchasing, enabled: "purchasingEnabled" },
  returns: { category: NotificationCategory.purchasing, enabled: "purchasingEnabled" },
  transfers: { category: NotificationCategory.transfers, enabled: "transfersEnabled" },
  stocktakes: { category: NotificationCategory.stocktakes, enabled: "stocktakesEnabled" },
  inventory: { category: NotificationCategory.inventory, enabled: "inventoryEnabled" },
  counter: { category: NotificationCategory.sales, enabled: "salesEnabled" },
  // Onboarding steps are not notified (workNotifications asks for explicit kinds); mapped for the type.
  setup: { category: NotificationCategory.system, enabled: "systemEnabled" },
  // Phone Work phase 4: a to-do given to someone ("New task: Clean the fridge").
  todos: { category: NotificationCategory.system, enabled: "systemEnabled" },
};

/** The notification category (and preference) a Daily work category's notices use. */
export function workNotificationCategory(category: WorkCategory): NotificationCategory {
  return WORK_NOTIFICATION[category].category;
}

/** Decisions that notify the people who may make them (W9 #71 / W11 #145). */
export const NOTIFIED_DECISION_KINDS = [
  "purchase_order.approve",
  "held_delivery.approve",
  "prepared_receipt.approve",
  "held_adjustment.approve",
  "transfer.approve",
  "goods_return.approve",
  "stocktake.approve",
  "sale_refund.approve",
  "supplier_cash_payout.approve",
  "counter_mismatch.review",
] as const satisfies readonly DailyWorkKind[];

/** Steps after a decision that notify: at the counter of a live branch, or the ones listed below. */
export const NOTIFIED_FOLLOW_UP_KINDS: readonly DailyWorkKind[] = [
  ...new Set<DailyWorkKind>([...approvedWaitingKinds(), "transfer.receive", "stocktake.post", "purchase_order.receive"]),
];

/** Follow-ups that notify on the web too, before the branch's counter is live. */
const WEB_FOLLOW_UP_KINDS = new Set<DailyWorkKind>(["transfer.receive", "stocktake.post"]);

export type DesiredNotification = {
  dedupeKey: string;
  branchId: string;
  category: NotificationCategory;
  severity: NotificationSeverity;
  title: string;
  message?: string;
  actionLabel: string;
  actionHref: string;
  entityType?: string;
  entityId?: string;
  requiresAction: boolean;
  metadata?: Prisma.InputJsonValue;
};

/** The stored fields a refresh compares, to skip writing an alert that hasn't changed. */
const COMPARED_FIELDS = {
  branchId: true,
  category: true,
  severity: true,
  title: true,
  message: true,
  actionLabel: true,
  actionHref: true,
  entityType: true,
  entityId: true,
  requiresAction: true,
  metadata: true,
} as const;

type ComparedAlert = {
  branchId: string | null;
  category: NotificationCategory;
  severity: NotificationSeverity;
  title: string;
  message: string | null;
  actionLabel: string | null;
  actionHref: string | null;
  entityType: string | null;
  entityId: string | null;
  requiresAction: boolean;
  metadata: unknown;
};

/** True when the stored alert already says exactly what the scan would write. */
export function sameAlert(stored: ComparedAlert, next: ComparedAlert): boolean {
  const metadata = (value: unknown) =>
    value === null || value === undefined || value === Prisma.JsonNull ? null : JSON.stringify(sortKeys(value));
  return (
    stored.branchId === next.branchId &&
    stored.category === next.category &&
    stored.severity === next.severity &&
    stored.title === next.title &&
    stored.message === next.message &&
    stored.actionLabel === next.actionLabel &&
    stored.actionHref === next.actionHref &&
    stored.entityType === next.entityType &&
    stored.entityId === next.entityId &&
    stored.requiresAction === next.requiresAction &&
    metadata(stored.metadata) === metadata(next.metadata)
  );
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value as Record<string, unknown>)
        .sort()
        .map((key) => [key, sortKeys((value as Record<string, unknown>)[key])]),
    );
  }
  return value;
}

@Injectable()
export class NotificationsService {
  private readonly stockRead: StockReadService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionsService,
    private readonly work: DailyWorkService,
    @Optional() stockRead?: StockReadService,
  ) {
    this.stockRead = stockRead ?? new StockReadService(prisma);
  }

  async list(
    user: RequestUser,
    branchId: string | undefined,
    query: ListNotificationsDto,
  ) {
    await this.refreshOperationalNotifications(user, branchId);
    const where = this.buildWhere(user, branchId, query);
    const baseWhere = this.buildWhere(user, branchId, {
      ...query,
      status: "all",
    });
    const take = query.take ?? 30;
    const skip = query.skip ?? 0;

    const statusWhere = (status: "snoozed" | "archived") =>
      this.buildWhere(user, branchId, { ...query, status });
    const [rows, filteredTotal, total, unread, actionRequired, snoozed, archived] =
      await Promise.all([
        this.prisma.notification.findMany({
          where,
          // Newest first. Pinning everything that needs action to the top buried a fresh
          // answer ("your delivery was accepted") under older requests still waiting.
          orderBy: { createdAt: "desc" },
          skip,
          take,
          include: { branch: { select: { id: true, name: true, code: true } } },
        }),
        this.prisma.notification.count({ where }),
        this.prisma.notification.count({
          where: baseWhere,
        }),
        this.prisma.notification.count({
          where: { ...baseWhere, readAt: null },
        }),
        this.prisma.notification.count({
          where: { ...baseWhere, requiresAction: true },
        }),
        this.prisma.notification.count({ where: statusWhere("snoozed") }),
        this.prisma.notification.count({ where: statusWhere("archived") }),
      ]);
    // N1 #391: what each notification offers (open; approve / reject for D1 decisions; assign
    // for owners and managers of the task's branch).
    const assignable = await this.assignableBranches(
      user,
      rows.flatMap((row) => (row.branchId ? [row.branchId] : [])),
    );
    const items = rows.map((row) => ({
      ...row,
      // M2 #398 (Dec 15): one-line words for the phone's Alerts tab.
      ...phoneWords(row),
      actions: notificationActions(row, { canAssign: (id) => assignable.has(id) }),
    }));

    return {
      items,
      filteredTotal,
      total,
      unread,
      actionRequired,
      snoozed,
      archived,
      skip,
      take,
    };
  }

  /** Branches where this person may assign Daily work (owner or manager with tenant.management),
   *  the same rule as `canManageDailyWorkAssignment`. */
  async assignableBranches(user: RequestUser, branchIds: readonly string[]): Promise<Set<string>> {
    const result = new Set<string>();
    for (const branchId of new Set(branchIds)) {
      const leads = user.branchRoles.some(
        (entry) =>
          entry.branchId === branchId &&
          (entry.role === RoleName.owner || entry.role === RoleName.manager),
      );
      if (!leads) continue;
      if ((await this.grantedPermissions(user, branchId)).has("tenant.management")) result.add(branchId);
    }
    return result;
  }

  /** The live Daily work task a notification stands for, as this person sees it at its branch. */
  findTask(user: RequestUser, branchId: string, itemId: string) {
    return this.work.findItem(user, branchId, itemId);
  }

  /** Cheap enough to poll: reads the stored rows, which the background scan keeps current. */
  async unreadCount(user: RequestUser, branchId?: string, query: UnreadCountDto = {}) {
    const unread = await this.prisma.notification.count({
      where: {
        tenantId: user.tenantId,
        recipientUserId: user.userId,
        archivedAt: null,
        resolvedAt: null,
        readAt: null,
        ...notSnoozed(),
        ...branchScope(branchId, branchIdsOf(user)),
        ...withoutTaskNotices(query.tasks),
      },
    });
    return { unread };
  }

  async getPreferences(tenantId: string, userId: string) {
    return this.prisma.notificationPreference.upsert({
      where: { tenantId_userId: { tenantId, userId } },
      create: { tenantId, userId },
      update: {},
    });
  }

  /** What Settings › Notifications shows: the stored switches, with the email categories
   *  resolved (a person on the role default sees what that default is). */
  preferencesView(user: Pick<RequestUser, "branchRoles">, preferences: Preferences) {
    return {
      ...preferences,
      emailCategories: effectiveEmailCategories(preferences.emailCategories, isOwner(user.branchRoles)),
      emailCategoriesDefault: preferences.emailCategories === null,
    };
  }

  async updatePreferences(
    tenantId: string,
    userId: string,
    dto: UpdateNotificationPreferencesDto,
  ) {
    // Null on a JSON column has to be spelt DbNull; it puts the role default back.
    const { emailCategories, pushBranchIds, ...rest } = dto;
    const data = {
      ...rest,
      ...(emailCategories === undefined
        ? {}
        : { emailCategories: emailCategories === null ? Prisma.DbNull : emailCategories }),
      ...(pushBranchIds === undefined
        ? {}
        : {
            pushBranchIds:
              pushBranchIds === null ? Prisma.DbNull : [...new Set(pushBranchIds)],
          }),
    };
    const preferences = await this.prisma.notificationPreference.upsert({
      where: { tenantId_userId: { tenantId, userId } },
      create: { tenantId, userId, ...data },
      update: data,
    });
    await this.clearRefreshThrottle(tenantId, userId);
    return preferences;
  }

  /**
   * Event-sourced notification (source stays the schema default, "domain_event" — distinct from
   * the threshold-based `operational_scan` alerts below) for every tenant user who currently
   * holds `requiredPermission` on at least one branch — owners always qualify regardless of the
   * permission, same bypass as everywhere else in this codebase. Used for admin/access events
   * (staff and role changes, branch and tenant settings changes) that owner/manager should hear
   * about but that have no "current state" to poll, unlike inventory/expiry/purchasing/etc.
   * Skips anyone who has turned the category off in their own preferences (a missing preference
   * row means default-enabled, matching `NotificationPreference`'s column defaults). A no-op if
   * there are no eligible recipients — callers don't need to check first.
   */
  async notifyByPermission(
    tenantId: string,
    requiredPermission: string,
    category: NotificationCategory,
    input: AdminNotificationInput,
    excludeUserId?: string,
    /** Only people who hold the permission *at this branch* — for a request about one branch's
     *  stock, not a tenant-wide event. Owners still qualify wherever they are. */
    opts: { branchId?: string } = {},
  ): Promise<number> {
    const recipientIds = await this.resolveRecipientsByPermission(
      tenantId,
      requiredPermission,
      excludeUserId,
      opts.branchId,
    );
    return this.deliver(tenantId, recipientIds, category, input, opts.branchId);
  }

  /**
   * N1 review S1: a request that waits for an approver (a write-off, a held or prepared
   * delivery) is one Daily work decision, and the scan already turns that into a notification
   * with Approve and Reject. Instead of a second "Approve a …" notice, this rebuilds the
   * approvers' notifications at that branch now, so the decision reaches them within seconds
   * rather than at the next scan. Returns how many people were refreshed. Never throws: a failed
   * refresh is caught up by the scan.
   */
  async refreshApprovers(
    tenantId: string,
    requiredPermission: string,
    branchId: string,
    excludeUserId?: string,
  ): Promise<number> {
    const candidates = await this.resolveRecipientsByPermission(
      tenantId,
      requiredPermission,
      excludeUserId,
      branchId,
    );
    const members = await activeMemberIds(this.prisma, tenantId, candidates);
    const ids = candidates.filter((userId) => members.has(userId));
    if (!ids.length) return 0;
    const [roles, users] = await Promise.all([
      this.prisma.userBranchRole.findMany({
        where: { tenantId, userId: { in: ids } },
        select: { userId: true, branchId: true, role: true, roleId: true },
      }),
      this.prisma.appUser.findMany({
        where: { id: { in: ids } },
        select: { id: true, email: true, fullName: true },
      }),
    ]);
    let refreshed = 0;
    for (const person of users) {
      const branchRoles = roles
        .filter((role) => role.userId === person.id)
        .map((role) => ({ branchId: role.branchId, role: role.role, roleId: role.roleId }));
      // The scan only builds notifications at branches the person works at.
      if (!branchRoles.some((role) => role.branchId === branchId)) continue;
      try {
        await this.prisma.notificationRefresh.deleteMany({
          where: { tenantId, userId: person.id, branchId },
        });
        await this.refreshOperationalNotifications(
          {
            userId: person.id,
            tenantId,
            email: person.email,
            fullName: person.fullName,
            branchRoles,
            authMethod: "bearer",
          },
          branchId,
        );
        refreshed += 1;
      } catch {
        // The next scan (within 2 minutes) builds it instead.
      }
    }
    return refreshed;
  }

  /**
   * A W7 counter alert (#81) to the roles its tenant setting names, for one branch. Switched-off
   * types reach nobody. Only `EMITTED_COUNTER_ALERT_TYPES` have a source today; the telemetry
   * types are delivered the same way once P2/P5 call this.
   */
  async notifyCounterAlert(
    tenantId: string,
    branchId: string,
    type: CounterAlertType,
    input: AdminNotificationInput,
    excludeUserId?: string,
    /**
     * The caller's transaction, so the alert commits (or not) with what it reports: no outbox
     * needed, since notifications are rows in the same database.
     */
    client?: Prisma.TransactionClient,
  ): Promise<number> {
    const db = client ?? this.prisma;
    const [settings, assignments] = await Promise.all([
      db.tenantSettings.findUnique({
        where: { tenantId },
        select: { counterAlertPolicy: true },
      }),
      db.userBranchRole.findMany({
        where: { tenantId, ...(excludeUserId ? { userId: { not: excludeUserId } } : {}) },
        select: { userId: true, branchId: true, role: true, roleRef: { select: { key: true } } },
      }),
    ]);
    const recipients = counterAlertRecipients(
      counterAlertRule(settings?.counterAlertPolicy, type),
      assignments.map((entry) => ({
        userId: entry.userId,
        branchId: entry.branchId,
        role: entry.role,
        roleKey: entry.roleRef?.key ?? null,
      })),
      branchId,
    );
    return this.deliver(
      tenantId,
      recipients,
      NotificationCategory.system,
      { ...input, entityType: input.entityType ?? `counter_alert.${type}` },
      branchId,
      client,
    );
  }

  private async deliver(
    tenantId: string,
    recipientIds: string[],
    category: NotificationCategory,
    input: AdminNotificationInput,
    branchId?: string,
    client?: Prisma.TransactionClient,
  ): Promise<number> {
    if (!recipientIds.length) return 0;
    const db = client ?? this.prisma;
    // A deactivated member keeps their branch roles; they hear nothing more from this pharmacy.
    const members = await activeMemberIds(db, tenantId, recipientIds);
    recipientIds = recipientIds.filter((userId) => members.has(userId));
    if (!recipientIds.length) return 0;

    const field = PREFERENCE_FIELD[category];
    const switchedOff = new Set(
      (
        await db.notificationPreference.findMany({
          where: {
            tenantId,
            userId: { in: recipientIds },
            ...({ [field]: false } as Prisma.NotificationPreferenceWhereInput),
          },
          select: { userId: true },
        })
      ).map((row) => row.userId),
    );
    // A missing preference row means every category is on (the column defaults).
    const recipients = recipientIds.filter((userId) => !switchedOff.has(userId));
    if (!recipients.length) return 0;

    await db.notification.createMany({
      data: recipients.map((recipientUserId) => ({
        tenantId,
        recipientUserId,
        branchId: branchId ?? null,
        category,
        severity: input.severity ?? NotificationSeverity.info,
        title: input.title,
        message: input.message ?? null,
        actionLabel: input.actionLabel ?? null,
        actionHref: input.actionHref ?? null,
        entityType: input.entityType ?? null,
        entityId: input.entityId ?? null,
        dedupeKey: eventDedupeKey(input.eventKey),
        requiresAction: input.requiresAction ?? false,
        criticalSince: input.severity === NotificationSeverity.critical ? new Date() : null,
        ...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
      })),
      // A named event already delivered to this person stays as it is.
      skipDuplicates: true,
    });
    return recipients.length;
  }

  /**
   * One notification to one person — the answer to something they asked for, such as the
   * decision on a delivery they sent for approval. Honours the same per-category preferences.
   */
  async notifyUser(
    tenantId: string,
    recipientUserId: string,
    category: NotificationCategory,
    input: AdminNotificationInput,
    opts: { branchId?: string } = {},
  ): Promise<void> {
    await this.deliver(tenantId, [recipientUserId], category, input, opts.branchId);
  }

  /**
   * Phone Work phase 2: tells the person a task was just given to them. The push shows only the
   * task's name and branch ("New task: Approve PO 0142 at Matale"), never an amount, and opens
   * Work on that task. The notice closes itself once the task is done (`closeTaskNotices`) and
   * stays off the Alerts tab, because the task is already on their Work list.
   */
  async notifyAssigned(
    tenantId: string,
    branchId: string,
    assigneeUserId: string,
    item: Pick<DailyWorkItem, "id" | "kind" | "title" | "category" | "href" | "action"> & {
      assignmentNote?: string | null;
      assignedAt?: string | null;
    },
    assignedByName: string,
  ): Promise<void> {
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, tenantId },
      select: { name: true },
    });
    const separator = item.id.indexOf(":");
    await this.notifyUser(
      tenantId,
      assigneeUserId,
      workNotificationCategory(item.category),
      {
        severity: NotificationSeverity.info,
        title: branch?.name ? `New task: ${item.title} at ${branch.name}` : `New task: ${item.title}`,
        message: item.assignmentNote?.trim() || `Assigned by ${assignedByName}`,
        actionLabel: item.action,
        actionHref: item.href,
        // The document, like the task's other notices, so a finished step closes this one too.
        entityType: item.kind.slice(0, item.kind.indexOf(".")),
        entityId: item.id.slice(separator + 1),
        requiresAction: false,
        eventKey: workAssignedEventKey(item.id, item.assignedAt ?? new Date()),
        metadata: { kind: item.kind, itemId: item.id, where: branch?.name ?? null },
      },
      { branchId },
    );
  }

  /** Closes the "New task" notice a person got for a task that has since gone to someone else. */
  async closeAssigned(tenantId: string, recipientUserId: string, itemId: string): Promise<void> {
    const now = new Date();
    await this.prisma.notification.updateMany({
      where: {
        tenantId,
        recipientUserId,
        resolvedAt: null,
        dedupeKey: { startsWith: eventDedupeKey(`work-assigned:${itemId}:`) },
      },
      data: { resolvedAt: now, readAt: now },
    });
  }

  private async resolveRecipientsByPermission(
    tenantId: string,
    requiredPermission: string,
    excludeUserId?: string,
    branchId?: string,
  ): Promise<string[]> {
    const rows = await this.prisma.userBranchRole.findMany({
      where: { tenantId, ...(excludeUserId ? { userId: { not: excludeUserId } } : {}) },
      select: { userId: true, branchId: true, role: true, roleId: true },
    });
    const byUser = new Map<string, typeof rows>();
    for (const row of rows) {
      const list = byUser.get(row.userId) ?? [];
      list.push(row);
      byUser.set(row.userId, list);
    }
    const recipients: string[] = [];
    for (const [userId, entries] of byUser) {
      if (entries.some((entry) => entry.role === RoleName.owner)) {
        recipients.push(userId);
        continue;
      }
      const scoped = branchId ? entries.filter((entry) => entry.branchId === branchId) : entries;
      if (!scoped.length) continue;
      const granted = await this.permissions.resolveGrantedKeys(scoped);
      if (granted.has(requiredPermission)) recipients.push(userId);
    }
    return recipients;
  }

  /**
   * Closes a person's open notifications when they can no longer act on them: deactivated or
   * removed from the pharmacy (every branch), or no longer holding a role at one branch. Closed
   * condition alerts come back by themselves if the person regains access and the condition holds.
   */
  async retireForPerson(tenantId: string, userId: string, opts: { branchId?: string } = {}) {
    const result = await this.prisma.notification.updateMany({
      where: {
        tenantId,
        recipientUserId: userId,
        resolvedAt: null,
        ...(opts.branchId ? { branchId: opts.branchId } : {}),
      },
      data: { resolvedAt: new Date() },
    });
    await this.clearRefreshThrottle(tenantId, userId);
    return result.count;
  }

  /** The scan's sweep: closes a person's open notices at branches they no longer work at (a
   *  removed role or a closed branch), which no refresh would otherwise visit again. */
  async retireOutsideBranches(tenantId: string, userId: string, branchIds: readonly string[]) {
    const result = await this.prisma.notification.updateMany({
      where: {
        tenantId,
        recipientUserId: userId,
        resolvedAt: null,
        branchId: { not: null, notIn: [...branchIds] },
      },
      data: { resolvedAt: new Date() },
    });
    return result.count;
  }

  async markRead(tenantId: string, userId: string, id: string) {
    const current = await this.findOwned(tenantId, userId, id);
    if (current.readAt) return current;
    return this.prisma.notification.update({
      where: { id, tenantId, recipientUserId: userId },
      data: { readAt: new Date() },
    });
  }

  async markAllRead(tenantId: string, userId: string, branchId?: string, branchIds?: readonly string[]) {
    const result = await this.prisma.notification.updateMany({
      where: {
        tenantId,
        recipientUserId: userId,
        archivedAt: null,
        resolvedAt: null,
        readAt: null,
        ...notSnoozed(),
        ...branchScope(branchId, branchIds),
      },
      data: { readAt: new Date() },
    });
    return { updated: result.count };
  }

  async archive(tenantId: string, userId: string, id: string) {
    await this.findOwned(tenantId, userId, id);
    return this.prisma.notification.update({
      where: { id, tenantId, recipientUserId: userId },
      data: { archivedAt: new Date(), readAt: new Date() },
    });
  }

  private async findOwned(tenantId: string, userId: string, id: string) {
    const row = await this.prisma.notification.findFirst({
      where: { id, tenantId, recipientUserId: userId },
    });
    if (!row) throw new NotFoundException("Notification not found");
    return row;
  }

  private buildWhere(
    user: Pick<RequestUser, "tenantId" | "userId" | "branchRoles">,
    branchId: string | undefined,
    query: ListNotificationsDto,
  ): Prisma.NotificationWhereInput {
    const { tenantId, userId } = user;
    const q = query.q?.trim();
    const now = new Date();
    // N1 #391: Snoozed and Archived are tabs of their own; every other view leaves them out.
    const lifecycle: Prisma.NotificationWhereInput =
      query.status === "snoozed"
        ? { archivedAt: null, snoozedUntil: { gt: now } }
        : query.status === "archived"
          ? { archivedAt: { not: null }, resolvedAt: null }
          : {
              archivedAt: null,
              resolvedAt: null,
              ...notSnoozed(now),
            };
    return {
      tenantId,
      recipientUserId: userId,
      ...lifecycle,
      ...branchScope(branchId, branchIdsOf(user)),
      ...(query.status === "unread" ? { readAt: null } : {}),
      ...(query.status === "action_required" ? { requiresAction: true } : {}),
      ...(query.category ? { category: query.category } : {}),
      ...withoutTaskNotices(query.tasks),
      ...(q || lifecycle.AND
        ? {
            AND: [
              ...((lifecycle.AND as Prisma.NotificationWhereInput[] | undefined) ?? []),
              ...(q
                ? [
                    {
                      OR: [
                        { title: { contains: q, mode: "insensitive" as const } },
                        { message: { contains: q, mode: "insensitive" as const } },
                      ],
                    },
                  ]
                : []),
            ],
          }
        : {}),
    };
  }

  /** Lets the next look rebuild this person's condition alerts at once (their settings changed). */
  async clearRefreshThrottle(tenantId: string, userId: string) {
    await this.prisma.notificationRefresh.deleteMany({
      where: { tenantId, userId },
    });
  }

  /**
   * Claims this person's condition-alert refresh at this branch, at most once per
   * `OPERATIONAL_REFRESH_MS`, across every API server: one row per person and branch, moved
   * forward only when it is old enough, in a single statement. False means someone else's
   * request (or this one a moment ago) already refreshed it.
   */
  private async claimRefresh(
    tenantId: string,
    userId: string,
    branchId: string,
  ): Promise<boolean> {
    const claimed = await this.prisma.$executeRaw`
      INSERT INTO notification_refresh (tenant_id, user_id, branch_id, refreshed_at)
      VALUES (${tenantId}::uuid, ${userId}::uuid, ${branchId}::uuid, now())
      ON CONFLICT (user_id, branch_id) DO UPDATE SET refreshed_at = now()
      WHERE notification_refresh.refreshed_at < now() - ${OPERATIONAL_REFRESH_MS} * interval '1 millisecond'`;
    return claimed > 0;
  }

  /**
   * Keeps durable operational alerts in sync. `NotificationScanService` calls this for every
   * person and branch every 2 minutes (N1 #391), and opening the list calls it too, so a fresh
   * look never waits for the next scan. Either way it runs at most once per user+branch every
   * 20 seconds, counted in the database so several API servers share the limit
   * (`claimRefresh`). Dedupe keys update an existing condition; conditions that disappear are
   * resolved automatically.
   */
  async refreshOperationalNotifications(
    user: RequestUser,
    branchId?: string,
    /** The scan shares branch-wide results (low stock, expiry) between people (N1 review). */
    opts: { facts?: BranchFactsCache } = {},
  ) {
    if (!branchId) return;
    if (!(await this.claimRefresh(user.tenantId, user.userId, branchId))) return;

    const [granted, preferences] = await Promise.all([
      this.grantedPermissions(user, branchId),
      this.getPreferences(user.tenantId, user.userId),
    ]);
    const desired = await this.collectOperationalNotifications(
      user,
      branchId,
      granted,
      preferences,
      opts.facts,
    );
    const desiredKeys = new Set(desired.map((item) => item.dedupeKey));
    const existing = await this.prisma.notification.findMany({
      where: {
        tenantId: user.tenantId,
        recipientUserId: user.userId,
        branchId,
        source: OPERATIONAL_SOURCE,
        // Dismissed ones too: a dismissed alert must still resolve when its condition clears,
        // so that it comes back (unread, undismissed) if the condition returns.
      },
      select: { id: true, dedupeKey: true, resolvedAt: true, ...COMPARED_FIELDS },
    });
    const now = new Date();

    const writes = desired.flatMap((item) => {
      const prior = existing.find((row) => row.dedupeKey === item.dedupeKey);
      const data = {
        branchId: item.branchId,
        category: item.category,
        severity: item.severity,
        title: item.title,
        message: item.message ?? null,
        actionLabel: item.actionLabel,
        actionHref: item.actionHref,
        entityType: item.entityType ?? null,
        entityId: item.entityId ?? null,
        requiresAction: item.requiresAction,
        metadata: item.metadata ?? Prisma.JsonNull,
        source: OPERATIONAL_SOURCE,
        resolvedAt: null,
      };
      // Nothing changed: leave the row alone (most refreshes write nothing).
      if (prior && !prior.resolvedAt && sameAlert(prior, data)) return [];
      const reopened = Boolean(prior?.resolvedAt);
      const critical = item.severity === NotificationSeverity.critical;
      const becameCritical =
        critical && (!prior || reopened || prior.severity !== NotificationSeverity.critical);
      const update = {
        ...data,
        ...(reopened ? { readAt: null, archivedAt: null, snoozedUntil: null, createdAt: now } : {}),
        // N1 review M3: the critical email follows when it became critical, so an alert that
        // returns, or turns critical, is emailed again.
        ...(becameCritical
          ? { criticalSince: now, emailStatus: null, emailedAt: null, emailAttempts: 0 }
          : critical
            ? {}
            : { criticalSince: null }),
      };
      return [
        this.prisma.notification.upsert({
          where: {
            tenantId_recipientUserId_dedupeKey: {
              tenantId: user.tenantId,
              recipientUserId: user.userId,
              dedupeKey: item.dedupeKey,
            },
          },
          create: {
            tenantId: user.tenantId,
            recipientUserId: user.userId,
            dedupeKey: item.dedupeKey,
            ...data,
            criticalSince: critical ? now : null,
          },
          update,
        }),
      ];
    });
    const resolves = existing
      .filter((row) => !desiredKeys.has(row.dedupeKey) && row.resolvedAt == null)
      .map((row) =>
        this.prisma.notification.update({
          where: {
            id: row.id,
            tenantId: user.tenantId,
            recipientUserId: user.userId,
          },
          data: { resolvedAt: now },
        }),
      );
    if (writes.length || resolves.length) {
      await this.prisma.$transaction([...writes, ...resolves]);
    }
    await this.resolveFinishedEscalations(user, branchId);
  }

  /** N1 review S2: an escalation notice closes once its task is done or has moved on. */
  private async resolveFinishedEscalations(user: RequestUser, branchId: string) {
    const open = await this.prisma.notification.findMany({
      where: {
        tenantId: user.tenantId,
        recipientUserId: user.userId,
        branchId,
        resolvedAt: null,
        dedupeKey: { startsWith: ESCALATION_PREFIX },
      },
      select: { id: true, dedupeKey: true },
    });
    for (const row of open) {
      const task = escalationTask(row.dedupeKey);
      if (!task) continue;
      const item = await this.work.findItem(user, branchId, task.itemId);
      if (item && item.kind === task.kind) continue;
      await this.prisma.notification.update({
        where: { id: row.id, tenantId: user.tenantId, recipientUserId: user.userId },
        data: { resolvedAt: new Date() },
      });
    }
  }

  /**
   * N1 review S2: closes the "please act" notices about a request once it is answered or
   * withdrawn (the requester's own "sent" / "declined" notices stay).
   */
  async resolveRequestNotices(
    tenantId: string,
    entityType: string,
    entityId: string,
    client?: Prisma.TransactionClient,
  ) {
    const db = client ?? this.prisma;
    await db.notification.updateMany({
      where: { tenantId, entityType, entityId, requiresAction: true, resolvedAt: null },
      data: { resolvedAt: new Date() },
    });
  }

  private async grantedPermissions(user: RequestUser, branchId: string) {
    const candidates = user.branchRoles.filter(
      (entry) => entry.branchId === branchId,
    );
    if (candidates.some((entry) => entry.role === RoleName.owner)) {
      return new Set(PERMISSION_KEYS);
    }
    return this.permissions.resolveGrantedKeys(candidates);
  }

  private async collectOperationalNotifications(
    user: RequestUser,
    branchId: string,
    granted: Set<string>,
    preferences: Preferences,
    facts?: BranchFactsCache,
  ): Promise<DesiredNotification[]> {
    const tenantId = user.tenantId;
    const branch = await this.prisma.branch.findFirst({
      where: { tenantId, id: branchId },
      select: { name: true, timezone: true, ...POS_ROLLOUT_SELECT },
    });
    if (!branch) return [];
    const rollout = resolvePosRollout(branch);
    const today = dateKeyToUtc(businessDateKey(safeTimeZone(branch.timezone)));
    // The same for everyone at the branch: worked out once per scan when the scan shares a cache.
    const branchFacts = (kind: string, build: () => Promise<DesiredNotification[]>) => {
      const key = `${tenantId}:${branchId}:${kind}`;
      if (!facts) return build();
      let job = facts.get(key);
      if (!job) {
        job = build();
        facts.set(key, job);
      }
      return job;
    };
    const jobs: Array<Promise<DesiredNotification[]>> = [
      this.workNotifications(user, branchId, branch.name, preferences),
    ];
    if (rollout.fallback && preferences.systemEnabled)
      jobs.push(
        this.fallbackEndingNotifications(
          user,
          branchId,
          branch.name,
          rollout.fallback.endsAt,
        ),
      );
    if (preferences.systemEnabled)
      jobs.push(
        this.counterTelemetryNotifications(user, branchId, branch.name),
      );
    if (granted.has("inventory.view")) {
      if (preferences.inventoryEnabled)
        jobs.push(branchFacts("low-stock", () => this.lowStockNotifications(tenantId, branchId, today)));
      if (preferences.expiryEnabled)
        jobs.push(branchFacts("expiry", () => this.expiryNotifications(tenantId, branchId, today)));
    }
    return (await Promise.all(jobs)).flat();
  }

  /**
   * N1 review S7: low stock from the running stock (`batch_stock`), as the Stock page counts it:
   * on hand less quarantined and reserved, in batches that may still be sold. Critical only when
   * a product that sold here in the last 30 days is out (owner decision, 12 Dec 2026); slow and
   * dead lines stay a warning. The message names a few of the products.
   */
  private async lowStockNotifications(tenantId: string, branchId: string, today: Date) {
    const [settings, rows] = await Promise.all([
      this.prisma.tenantSettings.findUnique({
        where: { tenantId },
        select: { lowStockThresholdUnits: true },
      }),
      this.stockRead.productTotals({ tenantId, branchId, today, nearExpiryCutoff: today }),
    ]);
    if (!rows.size) return [];
    const products = await this.prisma.product.findMany({
      where: { tenantId, isActive: true, rangeStatus: "RANGED", id: { in: [...rows.keys()] } },
      select: { id: true, name: true, reorderLevel: true },
    });
    const available = (id: string) => rows.get(id)?.available ?? 0;
    const fallback = settings?.lowStockThresholdUnits ?? 20;
    const affected = products.filter((product) => {
      const threshold = product.reorderLevel > 0 ? product.reorderLevel : fallback;
      return available(product.id) <= threshold;
    });
    if (!affected.length) return [];
    const out = affected.filter((product) => available(product.id) <= 0);
    const sellingOut = out.length
      ? new Set(
          (
            await this.prisma.stockLedger.findMany({
              where: {
                tenantId,
                branchId,
                movementType: "sale_out",
                occurredAt: { gte: new Date(Date.now() - LOW_STOCK_SELLING_WINDOW_MS) },
                productId: { in: out.map((product) => product.id) },
              },
              distinct: ["productId"],
              select: { productId: true },
            })
          ).map((row) => row.productId),
        )
      : new Set<string>();
    const urgent = out.filter((product) => sellingOut.has(product.id));
    // Name the most pressing ones: selling and out first, then out, then lowest left.
    const named = [...affected]
      .sort(
        (a, b) =>
          Number(sellingOut.has(b.id)) - Number(sellingOut.has(a.id)) ||
          available(a.id) - available(b.id) ||
          a.name.localeCompare(b.name),
      )
      .slice(0, LOW_STOCK_NAMED)
      .map((product) => product.name);
    const more = affected.length - named.length;
    const names = `${named.join(", ")}${more > 0 ? ` and ${more} more` : ""}.`;
    return [
      {
        dedupeKey: `operational:${branchId}:inventory:low-stock`,
        branchId,
        category: NotificationCategory.inventory,
        severity: urgent.length > 0 ? NotificationSeverity.critical : NotificationSeverity.warning,
        title: `${affected.length} product${affected.length === 1 ? " is" : "s are"} low on stock`,
        message:
          urgent.length > 0
            ? `${urgent.length} selling ${urgent.length === 1 ? "product is" : "products are"} out of stock. ${names}`
            : out.length > 0
              ? `${out.length} ${out.length === 1 ? "product is" : "products are"} out of stock. ${names}`
              : `Review reorder levels and order where needed. ${names}`,
        actionLabel: "Review stock",
        actionHref: "/inventory?view=low",
        entityType: "inventory_alert",
        requiresAction: true,
        metadata: { affectedCount: affected.length, outCount: out.length, sellingOutCount: urgent.length },
      },
    ];
  }

  /** `today` is the branch's own date (N1 review: not the server's clock). */
  private async expiryNotifications(tenantId: string, branchId: string, today: Date) {
    const settings = await this.prisma.tenantSettings.findUnique({
      where: { tenantId },
      select: { expiryWarningDays: true },
    });
    const horizon = new Date(today);
    horizon.setUTCDate(horizon.getUTCDate() + (settings?.expiryWarningDays ?? 30));
    const batches = await this.prisma.batch.findMany({
      where: { tenantId, branchId, expiryDate: { lte: horizon } },
      select: { id: true, expiryDate: true },
    });
    if (!batches.length) return [];
    // Running stock per batch (on hand includes quarantined units, which still need a decision).
    const stock = await this.prisma.batchStock.findMany({
      where: { tenantId, branchId, batchId: { in: batches.map((batch) => batch.id) } },
      select: { batchId: true, onHandQty: true },
    });
    const qty = new Map(stock.map((row) => [row.batchId, row.onHandQty]));
    const affected = batches.filter((batch) => (qty.get(batch.id) ?? 0) > 0);
    if (!affected.length) return [];
    const expiredCount = affected.filter(
      (batch) => batch.expiryDate < today,
    ).length;
    return [
      {
        dedupeKey: `operational:${branchId}:expiry:warning`,
        branchId,
        category: NotificationCategory.expiry,
        severity:
          expiredCount > 0
            ? NotificationSeverity.critical
            : NotificationSeverity.warning,
        title: `${affected.length} stocked batch${affected.length === 1 ? "" : "es"} need expiry review`,
        message:
          expiredCount > 0
            ? `${expiredCount} expired ${expiredCount === 1 ? "batch still has" : "batches still have"} on-hand stock.`
            : `These batches expire within ${settings?.expiryWarningDays ?? 30} days.`,
        actionLabel: "Review batches",
        actionHref: `/inventory/batches?nearExpiryDays=${settings?.expiryWarningDays ?? 30}`,
        entityType: "expiry_alert",
        requiresAction: true,
        metadata: { affectedCount: affected.length, expiredCount },
      },
    ];
  }

  /**
   * W9 #71 / W11 #145: every task notification is read from the daily-work model, so permissions,
   * branch scope, self-approval blocks and task stages match the dashboard exactly, and a
   * notification retires itself when its task changes stage (the stage is in the dedupe key).
   *
   * - Decisions: every approval kind the viewer may give now (`filter=approvals`, which leaves
   *   out requests blocked by the self-approval rule).
   * - Follow-ups: approved documents waiting at a live branch's counter; at the web, an incoming
   *   transfer to receive, an approved stocktake to post, and an overdue order to receive.
   * - Sales recovery, in scans of their own.
   *
   * Offline stock cases, stuck journals and expiring offline permissions are left to the counter
   * telemetry alerts, which already raise them for the recipients the tenant chose.
   */
  private async workNotifications(
    user: RequestUser,
    branchId: string,
    branchName: string,
    preferences: Preferences,
  ): Promise<DesiredNotification[]> {
    const scan = (filter: "all" | "approvals", kinds: readonly DailyWorkKind[], pageSize: number) =>
      this.work.get(user, branchId, { filter, page: 1 }, { pageSize, kinds, facts: false });
    const [decisions, followUps, ...recoveryByKind] = await Promise.all([
      scan("approvals", NOTIFIED_DECISION_KINDS, MAX_ACTION_ITEMS),
      scan("all", NOTIFIED_FOLLOW_UP_KINDS, MAX_ACTION_ITEMS),
      ...SALES_RECOVERY_DAILY_WORK_KINDS.map((kind) =>
        scan("all", [kind], SALES_RECOVERY_NOTIFICATION_CAP),
      ),
    ]);
    const items = [
      ...decisions.items.filter((item) => item.approval && !item.blocked),
      ...followUps.items.filter(
        (item) =>
          item.where === "counter" ||
          WEB_FOLLOW_UP_KINDS.has(item.kind) ||
          (item.kind === "purchase_order.receive" && item.overdue),
      ),
      ...recoveryByKind.flatMap((result) => result.items),
    ];
    const seen = new Set<string>();
    const notices = items
      .filter((item) => !seen.has(item.id) && Boolean(seen.add(item.id)))
      .filter((item) => preferences[WORK_NOTIFICATION[item.category].enabled]);
    const late = isOwner(user.branchRoles)
      ? await this.lateDecisionNotices(
          user.tenantId,
          decisions.items.filter((item) => item.approval && !item.blocked),
          branchId,
          preferences,
        )
      : [];
    return [...notices.map((item) => workNotification(item, branchId, branchName)), ...late];
  }

  /**
   * Phone Work phase 2: a decision still waiting after the pharmacy's alert time (48 h unless
   * changed) also reaches the owner on Alerts, once, as a reminder. It is a different notice from
   * the task itself, which stays on Work, and it closes with the task.
   */
  private async lateDecisionNotices(
    tenantId: string,
    decisions: DailyWorkItem[],
    branchId: string,
    preferences: Preferences,
    now = new Date(),
  ): Promise<DesiredNotification[]> {
    if (!decisions.length) return [];
    // A reminder is extra: if the setting can't be read, the default hours apply.
    let settings: Parameters<typeof lateDecisionHours>[0] = null;
    try {
      settings = await this.prisma.tenantSettings.findUnique({
        where: { tenantId },
        select: { workDecisionRaiseHours: true, workDecisionAlertHours: true },
      });
    } catch {
      settings = null;
    }
    const hours = lateDecisionHours(settings);
    return decisions
      .filter((item) => preferences[WORK_NOTIFICATION[item.category].enabled])
      .filter((item) => now.getTime() - new Date(item.createdAt).getTime() >= hours * 3_600_000)
      .map((item) => lateDecisionNotification(item, branchId, hours));
  }

  /** W7 `fallback_changed`: "ending" is a time rather than an event, so the scan raises it. */
  private async fallbackEndingNotifications(
    user: RequestUser,
    branchId: string,
    branchName: string,
    endsAt: string,
  ): Promise<DesiredNotification[]> {
    if (new Date(endsAt).getTime() - Date.now() > FALLBACK_ENDING_NOTICE_MS)
      return [];
    const receives = await this.counterAlertTypesFor(user, branchId, [
      "fallback_changed",
    ]);
    if (!receives.has("fallback_changed")) return [];
    return [
      {
        dedupeKey: `operational:${branchId}:counter-alert:fallback-ending:${endsAt}`,
        branchId,
        category: NotificationCategory.system,
        severity: NotificationSeverity.warning,
        title: `Web POS fallback at "${branchName}" ends soon`,
        message: `It ends at ${endsAt}. Checkout then returns to PharmaCeylon POS only.`,
        actionLabel: "Open branch settings",
        actionHref: "/settings/branches",
        entityType: "counter_alert.fallback_changed",
        entityId: branchId,
        requiresAction: false,
      },
    ];
  }

  /** Which of these counter alert types the tenant's policy sends this user at this branch. */
  private async counterAlertTypesFor(
    user: RequestUser,
    branchId: string,
    types: readonly CounterAlertType[],
  ): Promise<Set<CounterAlertType>> {
    const roleIds = user.branchRoles.flatMap((entry) =>
      entry.roleId ? [entry.roleId] : [],
    );
    const [settings, roles] = await Promise.all([
      this.prisma.tenantSettings.findUnique({
        where: { tenantId: user.tenantId },
        select: { counterAlertPolicy: true },
      }),
      this.prisma.role.findMany({
        where: { tenantId: user.tenantId, id: { in: roleIds } },
        select: { id: true, key: true },
      }),
    ]);
    const assignments = user.branchRoles.map((entry) => ({
      userId: user.userId,
      branchId: entry.branchId,
      role: entry.role,
      roleKey: roles.find((role) => role.id === entry.roleId)?.key ?? null,
    }));
    return new Set(
      types.filter((type) =>
        counterAlertRecipients(
          counterAlertRule(settings?.counterAlertPolicy, type),
          assignments,
          branchId,
        ).includes(user.userId),
      ),
    );
  }

  /**
   * W9 #71: counter alerts whose source is telemetry the server holds (check-ins, the offline
   * journal and its stock cases, the offline counter's permission and snapshot, incident notes),
   * raised by the same scan as other operational alerts so a cleared condition resolves itself.
   */
  private async counterTelemetryNotifications(
    user: RequestUser,
    branchId: string,
    branchName: string,
  ): Promise<DesiredNotification[]> {
    const tenantId = user.tenantId;
    const receives = await this.counterAlertTypesFor(
      user,
      branchId,
      COUNTER_TELEMETRY_TYPES,
    );
    if (receives.size === 0) return [];

    const [enrollments, journalRows, nomination, openIncidentNotes, alertSettings] =
      await Promise.all([
        this.prisma.terminalEnrollment.findMany({
          where: {
            tenantId,
            branchId,
            revokedAt: null,
            terminal: { retiredAt: null },
          },
          select: {
            id: true,
            terminal: {
              select: { label: true, counter: { select: { label: true } } },
            },
            checkIn: { select: { lastSeenAt: true } },
            sessions: {
              where: { tenantId, closedAt: null },
              select: { id: true },
              take: 1,
            },
          },
        }),
        this.prisma.$queryRaw<JournalStatusRow[]>(
          journalStatusQuery(tenantId, branchId),
        ),
        this.prisma.offlineTerminalNomination.findUnique({
          where: { tenantId_branchId: { tenantId, branchId } },
          select: { enrollmentId: true },
        }),
        receives.has("incident_note")
          ? this.prisma.offlineSupportRecord.count({
              where: incidentNotesWhere(tenantId, branchId, "accepted"),
            })
          : Promise.resolve(0),
        // #365: the trigger points the owner set in Settings › Counter alerts.
        this.prisma.tenantSettings.findUnique({
          where: { tenantId },
          select: { counterAlertPolicy: true },
        }),
      ]);

    const counters = enrollments.map((e) => ({
      enrollmentId: e.id,
      label: e.terminal.counter?.label ?? e.terminal.label,
      signedIn: e.sessions.length > 0,
      lastSeenAt: e.checkIn?.lastSeenAt.getTime() ?? null,
    }));
    const nominated = nomination
      ? counters.find((c) => c.enrollmentId === nomination.enrollmentId)
      : undefined;
    let offlineCounter: CounterTelemetryFacts["offlineCounter"] = null;
    if (nominated) {
      const [[grant], snapshot] = await Promise.all([
        this.prisma.$queryRaw<{ expires_at: bigint | number | null }[]>`
          SELECT max(("grant" -> 'payload' ->> 'expiresAt')::bigint) AS expires_at
            FROM offline_authority_issuance
           WHERE tenant_id = ${tenantId}::uuid AND branch_id = ${branchId}::uuid
             AND enrollment_id = ${nominated.enrollmentId}::uuid`,
        this.prisma.offlineStockSnapshot.findFirst({
          where: { tenantId, branchId, enrollmentId: nominated.enrollmentId },
          orderBy: { version: "desc" },
          select: { generatedAt: true },
        }),
      ]);
      offlineCounter = {
        ...nominated,
        grantExpiresAt:
          grant?.expires_at === null || grant?.expires_at === undefined
            ? null
            : Number(grant.expires_at),
        snapshotAt: snapshot?.generatedAt.getTime() ?? null,
      };
    }

    return counterTelemetryAlerts({
      branchName,
      now: Date.now(),
      counters,
      journals: journalSyncViews(journalRows).filter((j) => j.current),
      offlineCounter,
      openIncidentNotes,
      thresholds: {
        quietAfterMs:
          alertThresholdMinutes(counterAlertRule(alertSettings?.counterAlertPolicy, "counter_offline"), "counter_offline") *
          60_000,
        permissionNoticeMs:
          alertThresholdMinutes(
            counterAlertRule(alertSettings?.counterAlertPolicy, "permission_expiring"),
            "permission_expiring",
          ) * 60_000,
      },
    })
      .filter((alert) => receives.has(alert.type))
      .map((alert) => telemetryNotification(alert, branchId));
  }
}

const TELEMETRY_SEVERITY: Record<
  CounterTelemetryAlert["severity"],
  NotificationSeverity
> = {
  info: NotificationSeverity.info,
  warning: NotificationSeverity.warning,
  critical: NotificationSeverity.critical,
};

function telemetryNotification(
  alert: CounterTelemetryAlert,
  branchId: string,
): DesiredNotification {
  return {
    dedupeKey: `operational:${branchId}:counter-alert:${alert.key}`,
    branchId,
    category: NotificationCategory.system,
    severity: TELEMETRY_SEVERITY[alert.severity],
    title: alert.title,
    message: alert.message,
    actionLabel: alert.actionLabel,
    actionHref: alert.actionHref,
    entityType: `counter_alert.${alert.type}`,
    // `Notification.entityId` is a uuid: branch-wide counts point at the branch.
    entityId: alert.entityId ?? branchId,
    requiresAction: alert.severity !== "info",
  };
}

/** When a waiting decision reaches the owner's Alerts: never before it is first raised. */
export function lateDecisionHours(
  settings: { workDecisionRaiseHours?: number | null; workDecisionAlertHours?: number | null } | null,
): number {
  const raise = settings?.workDecisionRaiseHours ?? DEFAULT_DECISION_RAISE_HOURS;
  const alert = settings?.workDecisionAlertHours ?? DEFAULT_DECISION_ALERT_HOURS;
  return Math.max(raise, alert);
}

/**
 * The owner's reminder about a decision left waiting. Its key has `work-late`, not `work:`, so
 * the phone shows it on Alerts while the task itself stays on Work. No amounts.
 */
export function lateDecisionNotification(
  item: DailyWorkItem,
  branchId: string,
  hours: number,
): DesiredNotification {
  const days = hours % 24 === 0 ? hours / 24 : null;
  const waited = days ? `${days} day${days === 1 ? "" : "s"}` : `${hours} hours`;
  return {
    dedupeKey: `operational:${branchId}:work-late:${item.id}`,
    branchId,
    category: WORK_NOTIFICATION[item.category].category,
    severity: NotificationSeverity.warning,
    title: `Still waiting: ${item.title} ${item.reference}`.trim(),
    message: `Nobody has decided this for over ${waited}.`,
    actionLabel: item.action,
    actionHref: item.href,
    entityType: item.kind.slice(0, item.kind.indexOf(".")),
    entityId: item.id.slice(item.id.indexOf(":") + 1),
    requiresAction: false,
    metadata: { kind: item.kind, where: item.where, lateFor: item.id },
  };
}

/** Deep link to the document; its page shows the counter handoff. */
function workNotification(
  item: DailyWorkItem,
  branchId: string,
  branchName: string,
): DesiredNotification {
  const counter = item.where === "counter";
  return {
    dedupeKey: `operational:${branchId}:work:${item.id}:${item.kind}`,
    branchId,
    category: WORK_NOTIFICATION[item.category].category,
    severity: counter ? NotificationSeverity.info : NotificationSeverity.warning,
    title: counter
      ? `Approved — waiting at the counter · ${item.reference}`
      : `${item.title} ${item.reference}`,
    message: counter
      ? `${item.title} in PharmaCeylon POS at ${branchName}. ${item.detail}`
      : item.detail,
    actionLabel: counter ? "View details" : item.action,
    actionHref: item.href,
    entityType: item.kind.slice(0, item.kind.indexOf(".")),
    entityId: item.id.slice(item.id.indexOf(":") + 1),
    requiresAction: true,
    metadata: { kind: item.kind, where: item.where, itemId: item.id },
  };
}
