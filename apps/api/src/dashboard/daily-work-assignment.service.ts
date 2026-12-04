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
import type {
  DailyWorkAssigneeCandidate,
  DailyWorkAuditHistoryEntry,
  DailyWorkItem,
} from "@pharmaceylon/shared";
import { AuditService } from "../audit/audit.service";
import { PrismaService } from "../prisma/prisma.service";
import { AccessService } from "../security/access.service";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { defaultPermissionsForRole, PERMISSION_KEYS } from "../security/permission-catalog";
import { assertAssigneeMaySetOwnPriority, canManageDailyWorkAssignment } from "./daily-work-access";
import { DailyWorkService } from "./daily-work.service";
import { dailyWorkStepPermission } from "./daily-work-kind-permissions";
import type { DailyWorkAssignmentDto, DailyWorkPriorityDto } from "./dto/daily-work-assignment.dto";

const PRIORITY_REASON_MAX = 500;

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
  ): Promise<DailyWorkAssigneeCandidate[]> {
    await this.assertCanAssign(user, branchId);
    const item = await this.requireItem(user, branchId, itemId);
    const stepPermission = dailyWorkStepPermission(item.kind);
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
        Boolean(item.approval) && item.requester?.id === row.user.id;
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
    if (item.approval && item.requester?.id && !byUser.has(item.requester.id)) {
      const requesterUser = await this.prisma.appUser.findFirst({
        where: { id: item.requester.id, tenantId: user.tenantId },
        select: { fullName: true },
      });
      const fallbackRole = await this.prisma.userBranchRole.findFirst({
        where: { tenantId: user.tenantId, userId: item.requester.id },
        select: { role: true, roleRef: { select: { name: true } } },
      });
      byUser.set(item.requester.id, {
        id: item.requester.id,
        name: requesterUser?.fullName ?? item.requester.name,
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

  async putAssignment(
    user: RequestUser,
    branchId: string,
    itemId: string,
    dto: DailyWorkAssignmentDto,
  ): Promise<DailyWorkItem> {
    await this.assertCanAssign(user, branchId);
    const item = await this.requireItem(user, branchId, itemId);
    if (dto.assigneeId) {
      const candidates = await this.listAssignees(user, branchId, itemId);
      const pick = candidates.find((row) => row.id === dto.assigneeId);
      if (!pick?.eligible) {
        throw new UnprocessableEntityException({
          code: "not_eligible",
          reason: pick?.reason ?? "missing_permission",
        });
      }
    }
    const eventName = dto.assigneeId ? "daily_work.assigned" : "daily_work.unassigned";
    await this.writeState(user, branchId, itemId, dto.expectedVersion, async (tx, state, previousVersion) => {
      const from = state?.assigneeUserId ?? null;
      const data = dto.assigneeId
        ? {
            assigneeUserId: dto.assigneeId,
            assignedByUserId: user.userId,
            assignedAt: new Date(),
          }
        : {
            assigneeUserId: null,
            assignedByUserId: user.userId,
            assignedAt: new Date(),
          };
      const row = await this.upsertState(
        tx,
        user,
        user.tenantId,
        branchId,
        itemId,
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
          },
        },
        tx,
      );
    });
    return (await this.requireItem(user, branchId, itemId))!;
  }

  async putPriority(
    user: RequestUser,
    branchId: string,
    itemId: string,
    dto: DailyWorkPriorityDto,
  ): Promise<DailyWorkItem> {
    await this.assertCanAssign(user, branchId);
    const item = await this.requireItem(user, branchId, itemId);
    assertAssigneeMaySetOwnPriority(user, branchId, item.assignee?.id ?? null);
    if (dto.level !== null) {
      const reason = (dto.reason ?? "").trim();
      if (!reason) throw new BadRequestException("reason is required when setting priority");
      if (reason.length > PRIORITY_REASON_MAX) {
        throw new BadRequestException("reason is too long");
      }
    }
    const eventName = dto.level === null ? "daily_work.priority_reset" : "daily_work.priority_set";
    await this.writeState(user, branchId, itemId, dto.expectedVersion, async (tx, state, previousVersion) => {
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
        user.tenantId,
        branchId,
        itemId,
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
    });
    return (await this.requireItem(user, branchId, itemId))!;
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
    expectedVersion: number,
    mutate: (
      tx: Parameters<Parameters<PrismaService["$transaction"]>[0]>[0],
      state: Awaited<ReturnType<typeof this.loadState>>,
      previousVersion: number,
    ) => Promise<void>,
  ): Promise<void> {
    try {
      await this.prisma.$transaction(async (tx) => {
        const state = await this.loadState(tx, user.tenantId, branchId, itemId);
        const previousVersion = state?.version ?? 0;
        if (expectedVersion !== previousVersion) {
          throw await this.conflictError(user, branchId, itemId);
        }
        await mutate(tx, state, previousVersion);
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw await this.conflictError(user, branchId, itemId);
      }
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
    tx: Parameters<Parameters<PrismaService["$transaction"]>[0]>[0],
    user: RequestUser,
    tenantId: string,
    branchId: string,
    itemId: string,
    state: Awaited<ReturnType<typeof this.loadState>>,
    expectedVersion: number,
    data: Record<string, unknown>,
  ) {
    if (state) {
      const updated = await tx.dailyWorkItemState.updateMany({
        where: { tenantId, id: state.id, version: expectedVersion },
        data: { ...data, version: { increment: 1 } },
      });
      if (updated.count !== 1) {
        throw await this.conflictError(user, branchId, itemId);
      }
      return (await this.loadState(tx, tenantId, branchId, itemId))!;
    }
    if (expectedVersion !== 0) {
      throw await this.conflictError(user, branchId, itemId);
    }
    return tx.dailyWorkItemState.create({
      data: {
        tenantId,
        branchId,
        itemId,
        version: 1,
        ...data,
      },
    });
  }

  private async conflictError(
    user: RequestUser,
    branchId: string,
    itemId: string,
  ): Promise<HttpException> {
    const item = await this.work.findItem(user, branchId, itemId).catch(() => undefined);
    return new HttpException(
      {
        code: "assignment_conflict",
        assignmentVersion: item?.assignmentVersion ?? 0,
        assignee: item?.assignee ?? null,
        priority: item?.priority ?? 2,
        priorityOverride: item?.priorityOverride ?? null,
      },
      HttpStatus.CONFLICT,
    );
  }
}