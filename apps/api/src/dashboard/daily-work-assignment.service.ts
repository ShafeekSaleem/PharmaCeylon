import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { Prisma, RoleName } from "@prisma/client";
import {
  DAILY_WORK_ASSIGN_DUE_MAX_MS,
  DAILY_WORK_KINDS,
  DAILY_WORK_ASSIGN_NOTE_MAX,
  dailyWorkSnoozeMaxMs,
  isSuggestionKind,
  UNSNOOZABLE_DAILY_WORK_KINDS,
} from "@pharmaceylon/shared";
import type {
  DailyWorkAssigneeCandidate,
  DailyWorkAuditHistoryEntry,
  DailyWorkItem,
  DailyWorkPriorityOverride,
} from "@pharmaceylon/shared";
import { AuditService } from "../audit/audit.service";
import { businessDateKey, safeTimeZone, startOfBusinessDay } from "../common/business-date.util";
import { PrismaService } from "../prisma/prisma.service";
import { AccessService } from "../security/access.service";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { defaultPermissionsForRole, PERMISSION_KEYS } from "../security/permission-catalog";
import { assertAssigneeMaySetOwnPriority, canManageDailyWorkAssignment } from "./daily-work-access";
import { DailyWorkService } from "./daily-work.service";
import { dailyWorkStepPermission } from "./daily-work-kind-permissions";
import { enrichDailyWorkItems, type RawDailyWorkRow } from "./daily-work-enrichment";
import { ownerLabelsForTeamWork } from "./daily-work-team";
import {
  type AssigneeFacts,
  comparePickerCandidates,
  DAILY_WORK_FINISH_EVENTS,
  LAST_DID_WINDOW_MS,
  withAssigneeFacts,
} from "./daily-work-assignee-facts";
import type { DailyWorkQueryDto } from "./dto/daily-work-query.dto";
import type {
  DailyWorkAssignmentDto,
  DailyWorkEscalateDto,
  DailyWorkPriorityDto,
  DailyWorkSnoozeDto,
} from "./dto/daily-work-assignment.dto";

const PRIORITY_REASON_MAX = 500;

type TxClient = Parameters<Parameters<PrismaService["$transaction"]>[0]>[0];
type StateRow = Awaited<ReturnType<DailyWorkAssignmentService["loadState"]>>;

/**
 * Daily work assignment and priority writes. Routes on {@link DashboardController} carry no
 * `@RequirePermission`; each write path calls {@link assertCanAssign} (owner/manager +
 * `tenant.management` on `x-branch-id`) before mutating.
 */
@Injectable()
export class DailyWorkAssignmentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly work: DailyWorkService,
    private readonly audit: AuditService,
  ) {}

  async listAssignees(
    user: RequestUser,
    branchId: string,
    itemId: string,
    item?: DailyWorkItem,
  ): Promise<DailyWorkAssigneeCandidate[]> {
    await this.assertCanAssign(user, branchId);
    const resolved = item ?? (await this.requireItem(user, branchId, itemId));
    const stepPermission = dailyWorkStepPermission(resolved.kind);
    const branchRoles = await this.prisma.userBranchRole.findMany({
      where: { tenantId: user.tenantId, branchId },
      include: {
        user: { select: { id: true, fullName: true, isActive: true } },
        roleRef: { include: { permissions: true } },
      },
    });
    const byUser = new Map<string, DailyWorkAssigneeCandidate & { grants: Set<string> }>();
    for (const row of branchRoles) {
      const roleLabel = row.roleRef?.name ?? row.role;
      const isOwnerAtTenant = row.role === RoleName.owner;
      const roleGrants = isOwnerAtTenant
        ? new Set<string>(PERMISSION_KEYS)
        : row.roleRef
          ? new Set(
              row.roleRef.permissions
                .filter((p) => p.tenantId === user.tenantId)
                .map((p) => p.permissionKey),
            )
          : new Set(defaultPermissionsForRole(row.role));
      const existing = byUser.get(row.user.id);
      const grants = existing ? new Set([...existing.grants, ...roleGrants]) : roleGrants;
      const isRequester =
        Boolean(resolved.approval) && resolved.requester?.id === row.user.id;
      if (isRequester) {
        byUser.set(row.user.id, {
          id: row.user.id,
          name: row.user.fullName,
          role: existing?.role ?? roleLabel,
          eligible: false,
          reason: "requester_cannot_approve",
          grants,
        });
        continue;
      }
      if (!row.user.isActive) {
        byUser.set(row.user.id, {
          id: row.user.id,
          name: row.user.fullName,
          role: existing?.role ?? roleLabel,
          eligible: false,
          reason: "account_disabled",
          grants,
        });
        continue;
      }
      const hasPermission = grants.has(stepPermission);
      let eligible = hasPermission;
      let reason: DailyWorkAssigneeCandidate["reason"] = null;
      if (!hasPermission) {
        eligible = false;
        reason = "missing_permission";
      }
      byUser.set(row.user.id, {
        id: row.user.id,
        name: row.user.fullName,
        role: existing?.role ?? roleLabel,
        eligible,
        reason,
        grants,
      });
    }
    if (resolved.approval && resolved.requester?.id && !byUser.has(resolved.requester.id)) {
      const requesterUser = await this.prisma.appUser.findFirst({
        where: { id: resolved.requester.id, tenantId: user.tenantId },
        select: { fullName: true },
      });
      const fallbackRole = await this.prisma.userBranchRole.findFirst({
        where: { tenantId: user.tenantId, userId: resolved.requester.id },
        select: { role: true, roleRef: { select: { name: true } } },
      });
      byUser.set(resolved.requester.id, {
        id: resolved.requester.id,
        name: requesterUser?.fullName ?? resolved.requester.name,
        role: fallbackRole?.roleRef?.name ?? fallbackRole?.role ?? "",
        eligible: false,
        reason: "requester_cannot_approve",
        grants: new Set(),
      });
    }
    return [...byUser.values()]
      .map(({ grants: _g, ...row }) => row)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * Phone Work phase 2: the people picker. The same people and eligibility as
   * {@link listAssignees}, with who is on shift, how many open tasks each has here and when they
   * last did this kind of task, best first ({@link comparePickerCandidates}).
   */
  async pickAssignees(
    user: RequestUser,
    branchId: string,
    itemId: string,
  ): Promise<DailyWorkAssigneeCandidate[]> {
    await this.assertCanAssign(user, branchId);
    const item = await this.requireItem(user, branchId, itemId);
    const rows = await this.listAssignees(user, branchId, itemId, item);
    const facts = await this.assigneeFacts(
      user,
      branchId,
      item.kind,
      rows.map((row) => row.id),
    );
    return withAssigneeFacts(rows, facts, user.userId).sort(comparePickerCandidates);
  }

  /**
   * Phone Work phase 3: the picker for a task that doesn't exist yet (who counts a new
   * stocktake). Nobody is the requester, so only the step's permission and an active account count.
   */
  async pickPeopleForKind(
    user: RequestUser,
    branchId: string,
    kind: string,
  ): Promise<DailyWorkAssigneeCandidate[]> {
    if (!(DAILY_WORK_KINDS as readonly string[]).includes(kind)) {
      throw new BadRequestException("Unknown kind of task.");
    }
    await this.assertCanAssign(user, branchId);
    const item = { kind, approval: false, requester: null } as unknown as DailyWorkItem;
    const rows = await this.listAssignees(user, branchId, "", item);
    const facts = await this.assigneeFacts(
      user,
      branchId,
      item.kind,
      rows.map((row) => row.id),
    );
    return withAssigneeFacts(rows, facts, user.userId).sort(comparePickerCandidates);
  }

  private async assigneeFacts(
    user: RequestUser,
    branchId: string,
    kind: DailyWorkItem["kind"],
    ids: string[],
  ): Promise<AssigneeFacts> {
    const tenantId = user.tenantId;
    const now = new Date();
    const branch = await this.prisma.branch.findFirst({
      where: { tenantId, id: branchId },
      select: { timezone: true },
    });
    const timezone = safeTimeZone(branch?.timezone ?? "Asia/Colombo");
    const dayStart = startOfBusinessDay(timezone, businessDateKey(timezone, now));
    const finishEvents = [...(DAILY_WORK_FINISH_EVENTS[kind] ?? [])];
    const [shifts, counterSignIns, signIns, lastDone, work] = await Promise.all([
      this.prisma.tillShift.findMany({
        where: { tenantId, branchId, closedAt: null, staffUserId: { in: ids } },
        select: { staffUserId: true },
      }),
      this.prisma.terminalStaffSession.findMany({
        where: { tenantId, branchId, closedAt: null, staffUserId: { in: ids } },
        select: { staffUserId: true },
      }),
      this.prisma.session.findMany({
        where: {
          tenantId,
          userId: { in: ids },
          revokedAt: null,
          OR: [{ lastUsedAt: { gte: dayStart } }, { createdAt: { gte: dayStart } }],
        },
        select: { userId: true },
      }),
      finishEvents.length === 0
        ? Promise.resolve([] as Array<{ actorUserId: string | null; createdAt: Date }>)
        : this.prisma.auditEvent.findMany({
            where: {
              tenantId,
              branchId,
              eventName: { in: finishEvents },
              actorUserId: { in: ids },
              createdAt: { gte: new Date(now.getTime() - LAST_DID_WINDOW_MS) },
            },
            orderBy: { createdAt: "desc" },
            take: 200,
            select: { actorUserId: true, createdAt: true },
          }),
      // Open tasks: what this manager's list holds at the branch, counted by assignee.
      this.work
        .get(user, branchId, { filter: "all", page: 1 } as DailyWorkQueryDto, {
          snapshot: true,
          facts: false,
          includeSnoozed: true,
        })
        .catch(() => null),
    ]);
    const openTasks = new Map<string, number>();
    for (const row of work?.items ?? []) {
      const assigneeId = row.assignee?.id;
      if (assigneeId) openTasks.set(assigneeId, (openTasks.get(assigneeId) ?? 0) + 1);
    }
    const lastDidAt = new Map<string, Date>();
    for (const row of lastDone) {
      if (row.actorUserId && !lastDidAt.has(row.actorUserId)) {
        lastDidAt.set(row.actorUserId, row.createdAt);
      }
    }
    return {
      onShift: new Set([
        ...shifts.map((row) => row.staffUserId),
        ...counterSignIns.map((row) => row.staffUserId),
      ]),
      inToday: new Set(signIns.map((row) => row.userId)),
      openTasks,
      lastDidAt,
    };
  }

  async putAssignment(
    user: RequestUser,
    branchId: string,
    itemId: string,
    dto: DailyWorkAssignmentDto,
  ): Promise<DailyWorkItem> {
    return (await this.assign(user, branchId, itemId, dto)).item;
  }

  /**
   * {@link putAssignment}, also saying who had the task before this write, so the caller can tell
   * a person newly given the task (phone Work phase 2) and stay quiet on a re-save or an undo.
   */
  async assign(
    user: RequestUser,
    branchId: string,
    itemId: string,
    dto: DailyWorkAssignmentDto,
  ): Promise<{ item: DailyWorkItem; previousAssigneeId: string | null }> {
    await this.assertCanAssign(user, branchId);
    const item = await this.requireItem(user, branchId, itemId);
    if (this.isNoOpUnassign(item, dto)) {
      return { item, previousAssigneeId: null };
    }
    let previousAssigneeId: string | null = null;
    if (dto.assigneeId) {
      const candidates = await this.listAssignees(user, branchId, itemId, item);
      const pick = candidates.find((row) => row.id === dto.assigneeId);
      if (!pick?.eligible) {
        throw new UnprocessableEntityException({
          code: "not_eligible",
          reason: pick?.reason ?? "missing_permission",
        });
      }
    }
    const { note, dueAt } = assignmentExtras(dto);
    const eventName = dto.assigneeId ? "daily_work.assigned" : "daily_work.unassigned";
    const stateAfter = await this.writeState(user, branchId, itemId, item, dto.expectedVersion, async (tx, state, previousVersion) => {
      const from = state?.assigneeUserId ?? null;
      previousAssigneeId = from;
      // Phase 2: the note and due time belong to this assignment; taking the task off clears them.
      const data = dto.assigneeId
        ? {
            assigneeUserId: dto.assigneeId,
            assignedByUserId: user.userId,
            assignedAt: new Date(),
            note,
            dueAt,
          }
        : {
            assigneeUserId: null,
            assignedByUserId: user.userId,
            assignedAt: new Date(),
            note: null,
            dueAt: null,
          };
      const row = await this.upsertState(
        tx,
        user,
        branchId,
        itemId,
        item,
        state,
        previousVersion,
        data,
      );
      await this.audit.log(
        {
          tenantId: user.tenantId,
          branchId,
          actorUserId: user.userId,
          eventName,
          entityName: "daily_work_item",
          entityId: row.id,
          payload: {
            from,
            to: dto.assigneeId,
            reason: null,
            branchId,
            previousVersion,
            itemId,
            ...(dto.assigneeId && note ? { note } : {}),
            ...(dto.assigneeId && dueAt ? { dueAt: dueAt.toISOString() } : {}),
          },
        },
        tx,
      );
      return row;
    });
    return { item: await this.presentItem(user, branchId, item, stateAfter), previousAssigneeId };
  }

  async putPriority(
    user: RequestUser,
    branchId: string,
    itemId: string,
    dto: DailyWorkPriorityDto,
  ): Promise<DailyWorkItem> {
    await this.assertCanAssign(user, branchId);
    const item = await this.requireItem(user, branchId, itemId);
    assertAssigneeMaySetOwnPriority(user, item.assignee?.id ?? null);
    if (this.isNoOpPriorityReset(item, dto)) {
      return item;
    }
    if (dto.level !== null) {
      const reason = (dto.reason ?? "").trim();
      if (!reason) throw new BadRequestException("reason is required when setting priority");
      if (reason.length > PRIORITY_REASON_MAX) {
        throw new BadRequestException("reason is too long");
      }
    }
    const eventName = dto.level === null ? "daily_work.priority_reset" : "daily_work.priority_set";
    const stateAfter = await this.writeState(
      user,
      branchId,
      itemId,
      item,
      dto.expectedVersion,
      async (tx, state, previousVersion) => {
        assertAssigneeMaySetOwnPriority(user, state?.assigneeUserId ?? null);
        const from = state?.priorityOverride ?? null;
        const now = new Date();
        const data =
          dto.level === null
            ? {
                priorityOverride: null,
                priorityReason: null,
                prioritySetBy: null,
                prioritySetAt: null,
              }
            : {
                priorityOverride: dto.level,
                priorityReason: (dto.reason ?? "").trim(),
                prioritySetBy: user.userId,
                prioritySetAt: now,
              };
        const row = await this.upsertState(
          tx,
          user,
          branchId,
          itemId,
          item,
          state,
          previousVersion,
          data,
        );
        await this.audit.log(
          {
            tenantId: user.tenantId,
            branchId,
            actorUserId: user.userId,
            eventName,
            entityName: "daily_work_item",
            entityId: row.id,
            payload: {
              from,
              to: dto.level,
              reason: dto.level === null ? null : (dto.reason ?? "").trim(),
              branchId,
              previousVersion,
              itemId,
            },
          },
          tx,
        );
        return row;
      },
    );
    return this.presentItem(user, branchId, item, stateAfter);
  }

  /**
   * W11 #145 (decision 7 Dec 2026): anyone who can see a task at their active branch may escalate
   * it, the assignee and the requester included. It raises the task to urgent with the reason and
   * is audited as `daily_work.escalated`; the caller then notifies the branch's owners and
   * managers. It never approves, executes or changes the requester. A task already set to urgent
   * by hand is refused as `already_escalated`, so nobody is notified twice for one task.
   */
  async escalate(
    user: RequestUser,
    branchId: string,
    itemId: string,
    dto: DailyWorkEscalateDto,
  ): Promise<DailyWorkItem> {
    const item = await this.requireItem(user, branchId, itemId);
    const reason = (dto.reason ?? "").trim();
    if (!reason) throw new BadRequestException("reason is required to escalate");
    if (reason.length > PRIORITY_REASON_MAX) throw new BadRequestException("reason is too long");
    const stateAfter = await this.writeState(
      user,
      branchId,
      itemId,
      item,
      dto.expectedVersion,
      async (tx, state, previousVersion) => {
        if (state?.priorityOverride === 0) {
          throw new HttpException(
            { code: "already_escalated", message: "This task is already marked urgent." },
            HttpStatus.CONFLICT,
          );
        }
        const row = await this.upsertState(tx, user, branchId, itemId, item, state, previousVersion, {
          priorityOverride: 0,
          priorityReason: reason,
          prioritySetBy: user.userId,
          prioritySetAt: new Date(),
        });
        await this.audit.log(
          {
            tenantId: user.tenantId,
            branchId,
            actorUserId: user.userId,
            eventName: "daily_work.escalated",
            entityName: "daily_work_item",
            entityId: row.id,
            payload: {
              from: state?.priorityOverride ?? null,
              to: 0,
              reason,
              branchId,
              previousVersion,
              itemId,
            },
          },
          tx,
        );
        return row;
      },
    );
    return this.presentItem(user, branchId, item, stateAfter);
  }

  /**
   * W11 #145 (decision 7 Dec 2026): hide a task from the caller's own list until `until`, at most
   * 3 days ahead. Personal: nobody else's list changes and the document is untouched. Blocked,
   * overdue and recovery tasks can't be snoozed, and one that becomes overdue comes back early.
   */
  async snooze(
    user: RequestUser,
    branchId: string,
    itemId: string,
    dto: DailyWorkSnoozeDto,
  ): Promise<DailyWorkItem> {
    const item = await this.requireItem(user, branchId, itemId);
    const why = item.blocked
      ? "blocked"
      : item.overdue
        ? "overdue"
        : (UNSNOOZABLE_DAILY_WORK_KINDS as readonly string[]).includes(item.kind)
          ? "recovery"
          : null;
    if (why) throw new UnprocessableEntityException({ code: "cannot_snooze", reason: why });
    const until = new Date(dto.until);
    const now = Date.now();
    if (Number.isNaN(until.getTime()) || until.getTime() <= now) {
      throw new BadRequestException("until must be in the future");
    }
    // Phone Work phase 3b: a suggestion can be put away for a week ("Not now").
    if (until.getTime() > now + dailyWorkSnoozeMaxMs(item.kind)) {
      throw new BadRequestException(
        isSuggestionKind(item.kind)
          ? "A suggestion can be put away for at most 7 days"
          : "A task can be snoozed for at most 3 days",
      );
    }
    const where = {
      tenantId_branchId_itemId_userId: { tenantId: user.tenantId, branchId, itemId, userId: user.userId },
    };
    await this.prisma.$transaction(async (tx) => {
      const row = await tx.dailyWorkSnooze.upsert({
        where,
        create: { tenantId: user.tenantId, branchId, itemId, userId: user.userId, until },
        update: { until },
      });
      await this.audit.log(
        {
          tenantId: user.tenantId,
          branchId,
          actorUserId: user.userId,
          eventName: "daily_work.snoozed",
          entityName: "daily_work_snooze",
          entityId: row.id,
          payload: { itemId, until: until.toISOString(), branchId },
        },
        tx,
      );
    });
    return { ...item, snoozedUntil: until.toISOString() };
  }

  /** Bring a snoozed task back to the caller's list now. A task that isn't snoozed is a no-op. */
  async unsnooze(user: RequestUser, branchId: string, itemId: string): Promise<DailyWorkItem> {
    const item = await this.requireItem(user, branchId, itemId);
    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.dailyWorkSnooze.findUnique({
        where: {
          tenantId_branchId_itemId_userId: { tenantId: user.tenantId, branchId, itemId, userId: user.userId },
        },
      });
      if (!existing) return;
      await tx.dailyWorkSnooze.deleteMany({ where: { tenantId: user.tenantId, id: existing.id } });
      await this.audit.log(
        {
          tenantId: user.tenantId,
          branchId,
          actorUserId: user.userId,
          eventName: "daily_work.unsnoozed",
          entityName: "daily_work_snooze",
          entityId: existing.id,
          payload: { itemId, until: existing.until.toISOString(), branchId },
        },
        tx,
      );
    });
    return { ...item, snoozedUntil: null };
  }

  async getHistory(
    user: RequestUser,
    branchId: string,
    itemId: string,
    limit = 20,
  ): Promise<DailyWorkAuditHistoryEntry[]> {
    await this.requireItem(user, branchId, itemId);
    const state = await this.prisma.dailyWorkItemState.findUnique({
      where: {
        tenantId_branchId_itemId: {
          tenantId: user.tenantId,
          branchId,
          itemId,
        },
      },
      select: { id: true },
    });
    if (!state) return [];
    const rows = await this.prisma.auditEvent.findMany({
      where: {
        tenantId: user.tenantId,
        entityName: "daily_work_item",
        entityId: state.id,
      },
      orderBy: { createdAt: "desc" },
      take: limit,
      include: { actor: { select: { fullName: true } } },
    });
    return rows.map((row) => ({
      eventName: row.eventName,
      actorName: row.actor?.fullName ?? null,
      at: row.createdAt.toISOString(),
      payload: row.payload as Record<string, unknown>,
    }));
  }

  private isNoOpUnassign(item: DailyWorkItem, dto: DailyWorkAssignmentDto): boolean {
    return (
      dto.assigneeId === null &&
      !item.assignee &&
      dto.expectedVersion === item.assignmentVersion
    );
  }

  private isNoOpPriorityReset(item: DailyWorkItem, dto: DailyWorkPriorityDto): boolean {
    return (
      dto.level === null &&
      !item.priorityOverride &&
      dto.expectedVersion === item.assignmentVersion
    );
  }

  private async assertCanAssign(user: RequestUser, branchId: string): Promise<void> {
    const actor = await this.access.resolve(user, branchId);
    if (!canManageDailyWorkAssignment(user, branchId, actor)) {
      throw new ForbiddenException("Only branch owners and managers may assign daily work");
    }
  }

  private async requireItem(
    user: RequestUser,
    branchId: string,
    itemId: string,
  ): Promise<DailyWorkItem> {
    const item = await this.work.findItem(user, branchId, itemId);
    if (!item) throw new NotFoundException("Daily work item not found");
    if (item.branchId && item.branchId !== branchId) {
      throw new NotFoundException("Daily work item not found");
    }
    return item;
  }

  private async writeState(
    user: RequestUser,
    branchId: string,
    itemId: string,
    item: DailyWorkItem,
    expectedVersion: number,
    mutate: (
      tx: TxClient,
      state: StateRow,
      previousVersion: number,
    ) => Promise<NonNullable<StateRow>>,
  ): Promise<NonNullable<StateRow>> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const state = await this.loadState(tx, user.tenantId, branchId, itemId);
        const previousVersion = state?.version ?? 0;
        if (expectedVersion !== previousVersion) {
          throw await this.conflictFromState(tx, user, branchId, item, state);
        }
        return mutate(tx, state, previousVersion);
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw error;
    }
  }

  private async loadState(
    client: { dailyWorkItemState: PrismaService["dailyWorkItemState"] },
    tenantId: string,
    branchId: string,
    itemId: string,
  ) {
    return client.dailyWorkItemState.findUnique({
      where: { tenantId_branchId_itemId: { tenantId, branchId, itemId } },
    });
  }

  private async upsertState(
    tx: TxClient,
    user: RequestUser,
    branchId: string,
    itemId: string,
    item: DailyWorkItem,
    state: StateRow,
    expectedVersion: number,
    data: Record<string, unknown>,
  ) {
    const tenantId = user.tenantId;
    if (state) {
      const updated = await tx.dailyWorkItemState.updateMany({
        where: { tenantId, id: state.id, version: expectedVersion },
        data: { ...data, version: { increment: 1 } },
      });
      if (updated.count !== 1) {
        const current = await this.loadState(tx, tenantId, branchId, itemId);
        throw await this.conflictFromState(tx, user, branchId, item, current);
      }
      return (await this.loadState(tx, tenantId, branchId, itemId))!;
    }
    if (expectedVersion !== 0) {
      throw await this.conflictFromState(tx, user, branchId, item, state);
    }
    const inserted = await tx.dailyWorkItemState.createMany({
      data: [
        {
          version: 1,
          ...(data as Prisma.DailyWorkItemStateCreateManyInput),
          tenantId,
          branchId,
          itemId,
        },
      ],
      skipDuplicates: true,
    });
    if (inserted.count === 1) {
      return (await this.loadState(tx, tenantId, branchId, itemId))!;
    }
    const current = await this.loadStateForUpdate(tx, tenantId, branchId, itemId);
    throw await this.conflictFromState(tx, user, branchId, item, current);
  }

  private async loadStateForUpdate(
    tx: TxClient,
    tenantId: string,
    branchId: string,
    itemId: string,
  ): Promise<StateRow> {
    // tenant-scope: verified-parent — tenant, branch and item come from the authenticated write path.
    const rows = await tx.$queryRaw<StateRow[]>(Prisma.sql`
      SELECT
        id,
        tenant_id AS "tenantId",
        branch_id AS "branchId",
        item_id AS "itemId",
        assignee_user_id AS "assigneeUserId",
        assigned_by_user_id AS "assignedByUserId",
        assigned_at AS "assignedAt",
        priority_override AS "priorityOverride",
        priority_reason AS "priorityReason",
        priority_set_by AS "prioritySetBy",
        priority_set_at AS "prioritySetAt",
        note,
        due_at AS "dueAt",
        version,
        created_at AS "createdAt",
        updated_at AS "updatedAt"
      FROM daily_work_item_state
      WHERE tenant_id = ${tenantId}::uuid
        AND branch_id = ${branchId}::uuid
        AND item_id = ${itemId}
      FOR UPDATE
    `);
    return rows[0] ?? null;
  }

  /** Placeholder user for conflict enrichment when only tenantId is in scope (name lookup is tenant-scoped). */
  private async conflictFromState(
    client: { appUser: PrismaService["appUser"]; userBranchRole: PrismaService["userBranchRole"] },
    user: RequestUser,
    branchId: string,
    item: DailyWorkItem,
    state: StateRow,
  ): Promise<HttpException> {
    const body = await this.buildConflictBody(client, user, branchId, item, state);
    return new HttpException(body, HttpStatus.CONFLICT);
  }

  private async buildConflictBody(
    client: { appUser: PrismaService["appUser"]; userBranchRole: PrismaService["userBranchRole"] },
    user: RequestUser,
    branchId: string,
    item: DailyWorkItem,
    state: StateRow,
  ) {
    const version = state?.version ?? 0;
    const assignee = await this.resolveAssigneeForConflict(
      client,
      user.tenantId,
      branchId,
      state?.assigneeUserId ?? null,
    );
    const priorityOverride = await this.resolvePriorityOverrideForConflict(
      client,
      user.tenantId,
      state,
    );
    const priority = (state?.priorityOverride ?? item.priorityAuto) as 0 | 1 | 2;
    return {
      code: "assignment_conflict" as const,
      assignmentVersion: version,
      assignee,
      priority,
      priorityOverride,
    };
  }

  private async resolveAssigneeForConflict(
    client: { appUser: PrismaService["appUser"]; userBranchRole: PrismaService["userBranchRole"] },
    tenantId: string,
    branchId: string,
    assigneeUserId: string | null,
  ) {
    if (!assigneeUserId) return null;
    const [profile, roleRow] = await Promise.all([
      client.appUser.findFirst({
        where: { id: assigneeUserId, tenantId },
        select: { id: true, fullName: true },
      }),
      client.userBranchRole.findFirst({
        where: { tenantId, branchId, userId: assigneeUserId },
        select: { role: true, roleRef: { select: { name: true } } },
      }),
    ]);
    if (!profile) return null;
    return {
      id: profile.id,
      name: profile.fullName,
      role: roleRow?.roleRef?.name ?? roleRow?.role ?? "staff",
    };
  }

  private async resolvePriorityOverrideForConflict(
    client: { appUser: PrismaService["appUser"] },
    tenantId: string,
    state: StateRow,
  ): Promise<DailyWorkPriorityOverride | null> {
    if (
      state?.priorityOverride === null ||
      state?.priorityOverride === undefined ||
      !state.priorityReason ||
      !state.prioritySetAt
    ) {
      return null;
    }
    const setByUser = state.prioritySetBy
      ? await client.appUser.findFirst({
          where: { id: state.prioritySetBy, tenantId },
          select: { id: true, fullName: true },
        })
      : null;
    if (!setByUser) return null;
    return {
      level: state.priorityOverride as 0 | 1 | 2,
      reason: state.priorityReason,
      setBy: { id: setByUser.id, name: setByUser.fullName },
      setAt: state.prioritySetAt.toISOString(),
    };
  }

  private async presentItem(
    user: RequestUser,
    branchId: string,
    item: DailyWorkItem,
    state: StateRow,
  ): Promise<DailyWorkItem> {
    const actor = await this.access.resolve(user, branchId);
    const teamLabels = ownerLabelsForTeamWork(actor.roleKeys);
    const assigneeUserId = state?.assigneeUserId ?? null;
    const assignedByUserId = state?.assignedByUserId ?? null;
    const sourceMine = Boolean(item.mine && !item.assignee);
    const mine = assigneeUserId === user.userId || (!assigneeUserId && sourceMine);
    const team =
      !item.blocked &&
      !mine &&
      ((!assigneeUserId && teamLabels.includes(item.owner)) ||
        Boolean(
          assigneeUserId &&
            assigneeUserId !== user.userId &&
            assignedByUserId === user.userId,
        ));

    const userIds = new Set<string>();
    if (assigneeUserId) userIds.add(assigneeUserId);
    if (assignedByUserId) userIds.add(assignedByUserId);
    if (state?.prioritySetBy) userIds.add(state.prioritySetBy);

    const profiles = await this.prisma.userBranchRole.findMany({
      where: { tenantId: user.tenantId, branchId, userId: { in: [...userIds] } },
      include: { roleRef: { select: { name: true } } },
    });
    const roleByUser = new Map(
      profiles.map((row) => [row.userId, row.roleRef?.name ?? row.role]),
    );
    const users = await this.prisma.appUser.findMany({
      where: { tenantId: user.tenantId, id: { in: [...userIds] } },
      select: { id: true, fullName: true },
    });
    const cards = new Map<string, { id: string; fullName: string; role: string }>();
    for (const profile of users) {
      cards.set(profile.id, {
        id: profile.id,
        fullName: profile.fullName,
        role: roleByUser.get(profile.id) ?? "staff",
      });
    }

    const raw: RawDailyWorkRow = {
      ...item,
      mine,
      team,
      assigneeUserId,
      assignedByUserId,
      assignedAt: state?.assignedAt?.toISOString() ?? null,
      priorityOverrideLevel: state?.priorityOverride ?? null,
      priorityReason: state?.priorityReason ?? null,
      prioritySetByUserId: state?.prioritySetBy ?? null,
      prioritySetAt: state?.prioritySetAt?.toISOString() ?? null,
      assignmentVersion: state?.version ?? 0,
      priority: (state?.priorityOverride ?? item.priorityAuto) as 0 | 1 | 2,
      ...withAssignmentDue(item, state),
    };
    const requesters = new Map([[item.id, item.requester]]);
    return enrichDailyWorkItems([raw], user, branchId, actor, cards, requesters)[0]!;
  }
}

/** Phase 2: the note and due time sent with an assignment, checked. */
export function assignmentExtras(
  dto: Pick<DailyWorkAssignmentDto, "assigneeId" | "note" | "dueAt">,
  now: number = Date.now(),
): { note: string | null; dueAt: Date | null } {
  if (!dto.assigneeId) return { note: null, dueAt: null };
  const note = (dto.note ?? "").replace(/\s+/g, " ").trim();
  if (note.length > DAILY_WORK_ASSIGN_NOTE_MAX) throw new BadRequestException("note is too long");
  let dueAt: Date | null = null;
  if (dto.dueAt) {
    dueAt = new Date(dto.dueAt);
    if (Number.isNaN(dueAt.getTime()) || dueAt.getTime() <= now) {
      throw new BadRequestException("dueAt must be in the future");
    }
    if (dueAt.getTime() > now + DAILY_WORK_ASSIGN_DUE_MAX_MS) {
      throw new BadRequestException("dueAt can be at most 60 days ahead");
    }
  }
  return { note: note || null, dueAt };
}

/**
 * The item's note, due time and deadline after a write. The list counts the earlier of the
 * document's deadline and the assignment's; an earlier assignment due time is the only change a
 * write can make to it here, and the next read of the list settles the rest.
 */
function withAssignmentDue(
  item: DailyWorkItem,
  state: { note?: string | null; dueAt?: Date | null } | null,
): Pick<DailyWorkItem, "assignmentNote" | "assignmentDueAt" | "dueAt" | "overdue"> {
  const assignmentDueAt = state?.dueAt ?? null;
  const current = item.dueAt ? Date.parse(item.dueAt) : null;
  const dueAt =
    assignmentDueAt && (current === null || assignmentDueAt.getTime() < current)
      ? assignmentDueAt.toISOString()
      : item.dueAt;
  return {
    assignmentNote: state?.note ?? null,
    assignmentDueAt: assignmentDueAt?.toISOString() ?? null,
    dueAt,
    overdue: dueAt ? Date.parse(dueAt) <= Date.now() : item.overdue,
  };
}
