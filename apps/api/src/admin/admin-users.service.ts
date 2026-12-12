import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { NotificationCategory, NotificationSeverity, RoleName } from "@prisma/client";
import * as bcrypt from "bcrypt";
import { PrismaService } from "../prisma/prisma.service";
import { AuditService } from "../audit/audit.service";
import { AuthService } from "../auth/auth.service";
import { UserContextService } from "../auth/user-context.service";
import { NotificationsService } from "../notifications/notifications.service";
import { MAX_PIN_LOCKOUTS } from "../terminals/pos-pin";
import { AssignBranchRoleDto } from "./dto/assign-branch-role.dto";
import { CreateTenantUserDto } from "./dto/create-tenant-user.dto";
import { UpdateUserDto } from "./dto/update-user.dto";

/** Owner/manager get an "Access & Approvals" notification for these — see the
 *  `notifyByPermission` call sites below. Gated on `users.view`, which every built-in owner and
 *  manager holds by default and is the same permission the Users & Roles nav item checks. */
const ACCESS_NOTIFICATION_PERMISSION = "users.view";

/**
 * #365: the "At the counter" column. `off` is a PIN switched off after repeated locks until they
 * sign in with their password; `locked` a timed lock still running; `none` no PIN yet.
 */
export type CounterPinState = "set" | "none" | "locked" | "off";

export function counterPinState(
  u: { posPinHash: string | null; posPinLockedUntil: Date | null; posPinLockouts: number },
  now: number,
): CounterPinState {
  if (!u.posPinHash) return "none";
  if (u.posPinLockouts >= MAX_PIN_LOCKOUTS) return "off";
  if (u.posPinLockedUntil && u.posPinLockedUntil.getTime() > now) return "locked";
  return "set";
}

@Injectable()
export class AdminUsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly userContext: UserContextService,
    private readonly authService: AuthService,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * All active branches for the tenant, unscoped by the caller's own
   * branchRoles — unlike `GET /tenant/branches`, which only returns branches
   * the caller personally has a role on. Owner/manager admin pages need the
   * full tenant picture (e.g. another manager's branches) regardless of the
   * caller's own assignments.
   */
  async listAllBranches(tenantId: string) {
    return this.prisma.branch.findMany({
      where: { tenantId, isActive: true },
      select: { id: true, code: true, name: true, city: true, timezone: true },
      orderBy: { code: "asc" },
    });
  }

  async listUsers(tenantId: string) {
    const users = await this.prisma.appUser.findMany({
      where: { tenantMemberships: { some: { tenantId } } },
      orderBy: { email: "asc" },
      select: {
        id: true,
        email: true,
        fullName: true,
        createdAt: true,
        posPinHash: true,
        posPinLockedUntil: true,
        posPinLockouts: true,
        tenantMemberships: {
          where: { tenantId },
          select: { isActive: true },
        },
        userBranchRoles: {
          where: { tenantId },
          select: {
            id: true,
            branchId: true,
            role: true,
            roleId: true,
            roleRef: { select: { id: true, name: true, key: true } },
          },
        },
      },
    });
    const activity = await this.lastActiveByUser(
      tenantId,
      users.map((u) => u.id),
    );
    const now = Date.now();
    return users.map(
      ({ tenantMemberships, posPinHash, posPinLockedUntil, posPinLockouts, ...user }) => ({
        ...user,
        isActive: tenantMemberships[0]?.isActive ?? false,
        lastActiveAt: activity.get(user.id) ?? null,
        counterPin: counterPinState(
          { posPinHash, posPinLockedUntil, posPinLockouts },
          now,
        ),
      }),
    );
  }

  /**
   * #365: when each person last did anything in this pharmacy: the latest of a web or counter
   * login's last refresh (or its start, if never refreshed) and a counter PIN sign-in opening or
   * closing. Two grouped queries for the whole list, tenant-scoped.
   */
  private async lastActiveByUser(tenantId: string, userIds: string[]) {
    const latest = new Map<string, Date>();
    if (userIds.length === 0) return latest;
    const bump = (id: string, ...dates: (Date | null | undefined)[]) => {
      for (const d of dates) {
        if (d && (!latest.has(id) || d > latest.get(id)!)) latest.set(id, d);
      }
    };
    const [sessions, counter] = await Promise.all([
      this.prisma.session.groupBy({
        by: ["userId"],
        where: { tenantId, userId: { in: userIds } },
        _max: { lastUsedAt: true, createdAt: true },
      }),
      this.prisma.terminalStaffSession.groupBy({
        by: ["staffUserId"],
        where: { tenantId, staffUserId: { in: userIds } },
        _max: { openedAt: true, closedAt: true },
      }),
    ]);
    for (const g of sessions) bump(g.userId, g._max.lastUsedAt, g._max.createdAt);
    for (const g of counter) bump(g.staffUserId, g._max.openedAt, g._max.closedAt);
    return latest;
  }

  async createUser(actorTenantId: string, actorUserId: string, dto: CreateTenantUserDto) {
    const email = dto.email.toLowerCase().trim();
    const hash = await bcrypt.hash(dto.password, 10);
    try {
      const user = await this.prisma.appUser.create({
        data: {
          tenantId: actorTenantId,
          email,
          fullName: dto.fullName.trim(),
          passwordHash: hash,
          tenantMemberships: { create: { tenantId: actorTenantId } },
        },
        select: {
          id: true,
          email: true,
          fullName: true,
          isActive: true,
          createdAt: true,
          userBranchRoles: true,
        },
      });
      await this.audit.log({
        tenantId: actorTenantId,
        actorUserId: actorUserId,
        eventName: "user.created",
        entityName: "app_user",
        entityId: user.id,
        payload: { email: user.email },
      });
      await this.notifications.notifyByPermission(
        actorTenantId,
        ACCESS_NOTIFICATION_PERMISSION,
        NotificationCategory.compliance,
        {
          title: `${user.fullName} was added as a new staff member`,
          actionHref: "/users",
          entityType: "app_user",
          entityId: user.id,
        },
        actorUserId,
      );
      return user;
    } catch (e: unknown) {
      const code = (e as { code?: string })?.code;
      if (code === "P2002") {
        throw new ConflictException("Email is already registered");
      }
      throw e;
    }
  }

  async assignBranchRole(
    tenantId: string,
    actorUserId: string,
    actorIsOwner: boolean,
    targetUserId: string,
    dto: AssignBranchRoleDto,
  ) {
    if (dto.role === RoleName.owner && !actorIsOwner) {
      throw new ForbiddenException("Only an owner can grant the owner role");
    }

    const target = await this.prisma.appUser.findFirst({
      where: { id: targetUserId, tenantMemberships: { some: { tenantId, isActive: true } } },
    });
    if (!target) throw new NotFoundException("User not found");

    const branch = await this.prisma.branch.findFirst({
      where: { id: dto.branchId, tenantId },
    });
    if (!branch) throw new NotFoundException("Branch not found");

    const roleId = await this.resolveRoleId(tenantId, dto.role, dto.roleId);

    const row = await this.prisma.userBranchRole.upsert({
      where: {
        tenantId_userId_branchId_role: {
          tenantId,
          userId: targetUserId,
          branchId: dto.branchId,
          role: dto.role,
        },
      },
      create: {
        tenantId,
        userId: targetUserId,
        branchId: dto.branchId,
        role: dto.role,
        roleId,
      },
      // Self-heals a mapping created before this tenant's Role rows existed.
      update: { roleId },
    });
    this.userContext.invalidate(targetUserId);
    await this.audit.log({
      tenantId,
      actorUserId,
      eventName: "user.branch_role.assigned",
      entityName: "user_branch_role",
      entityId: row.id,
      payload: { targetUserId, branchId: dto.branchId, role: dto.role },
    });
    await this.notifications.notifyByPermission(
      tenantId,
      ACCESS_NOTIFICATION_PERMISSION,
      NotificationCategory.compliance,
      {
        title: `${target.fullName}'s access changed`,
        message: `${branch.name} · now ${dto.role}`,
        actionHref: "/users",
        entityType: "app_user",
        entityId: targetUserId,
      },
      actorUserId,
    );
    return row;
  }

  /**
   * Resolves the `Role` row a `UserBranchRole` mapping should point at for
   * permission resolution. Built-in roles resolve automatically from the
   * tenant's seeded system Role (`Role.key === role`); `custom` requires an
   * explicit `roleId` naming one of the tenant's custom roles.
   */
  private async resolveRoleId(
    tenantId: string,
    role: RoleName,
    explicitRoleId?: string,
  ): Promise<string | null> {
    if (role === RoleName.custom) {
      if (!explicitRoleId) {
        throw new BadRequestException("roleId is required when assigning a custom role");
      }
      const roleRow = await this.prisma.role.findFirst({
        where: { id: explicitRoleId, tenantId },
      });
      if (!roleRow) throw new NotFoundException("Role not found");
      return roleRow.id;
    }
    const roleRow = await this.prisma.role.findUnique({
      where: { tenantId_key: { tenantId, key: role } },
    });
    return roleRow?.id ?? null;
  }

  async removeBranchRole(
    tenantId: string,
    actorUserId: string,
    actorIsOwner: boolean,
    targetUserId: string,
    mappingId: string,
  ) {
    const row = await this.prisma.userBranchRole.findFirst({
      where: { id: mappingId, tenantId, userId: targetUserId },
      include: {
        user: { select: { fullName: true } },
        branch: { select: { name: true } },
      },
    });
    if (!row) throw new NotFoundException("Role mapping not found");
    if (row.role === RoleName.owner && targetUserId === actorUserId) {
      throw new ForbiddenException("Cannot remove your own owner role mapping");
    }
    if (row.role === RoleName.owner && !actorIsOwner) {
      throw new ForbiddenException("Only an owner can remove another owner's role mapping");
    }
    await this.prisma.userBranchRole.delete({ where: { id: mappingId, tenantId } });
    this.userContext.invalidate(targetUserId);
    // N1 review: notices about a branch the person no longer works at stop showing.
    const stillThere = await this.prisma.userBranchRole.count({
      where: { tenantId, userId: targetUserId, branchId: row.branchId },
    });
    if (!stillThere) {
      await this.notifications.retireForPerson(tenantId, targetUserId, { branchId: row.branchId });
    }
    await this.audit.log({
      tenantId,
      actorUserId,
      eventName: "user.branch_role.removed",
      entityName: "user_branch_role",
      entityId: mappingId,
      payload: { targetUserId },
    });
    await this.notifications.notifyByPermission(
      tenantId,
      ACCESS_NOTIFICATION_PERMISSION,
      NotificationCategory.compliance,
      {
        severity: NotificationSeverity.warning,
        title: `${row.user.fullName}'s ${row.role} role was removed`,
        message: row.branch.name,
        actionHref: "/users",
        entityType: "app_user",
        entityId: targetUserId,
      },
      actorUserId,
    );
    return { ok: true };
  }

  async updateUser(
    tenantId: string,
    actorUserId: string,
    actorIsOwner: boolean,
    targetUserId: string,
    dto: UpdateUserDto,
  ) {
    const target = await this.prisma.appUser.findFirst({
      where: { id: targetUserId, tenantMemberships: { some: { tenantId } } },
      include: {
        tenantMemberships: { where: { tenantId }, select: { isActive: true } },
        userBranchRoles: { where: { tenantId }, select: { role: true } },
      },
    });
    if (!target) throw new NotFoundException("User not found");

    const targetIsOwner = target.userBranchRoles.some((r) => r.role === RoleName.owner);
    if (targetIsOwner && !actorIsOwner) {
      throw new ForbiddenException("Only an owner can modify another owner's account");
    }

    if (dto.isActive === false) {
      if (targetUserId === actorUserId) {
        throw new ForbiddenException("You cannot deactivate your own account");
      }
      if (targetIsOwner) {
        const owners = await this.prisma.userBranchRole.findMany({
          where: { tenantId, role: RoleName.owner },
          select: { userId: true },
          distinct: ["userId"],
        });
        if (owners.length <= 1) {
          throw new ForbiddenException("Cannot deactivate the tenant's only owner");
        }
      }
    }

    let updatedName = target.fullName;
    await this.prisma.$transaction(async (tx) => {
      if (dto.fullName != null) {
        // tenant-scope: verified-parent — target was resolved through this tenant membership.
        const renamed = await tx.appUser.update({
          where: { id: targetUserId },
          data: { fullName: dto.fullName.trim() },
          select: { fullName: true },
        });
        updatedName = renamed.fullName;
      }
      if (dto.isActive != null) {
        await tx.tenantMembership.update({
          where: { tenantId_userId: { tenantId, userId: targetUserId } },
          data: { isActive: dto.isActive },
        });
      }
    });
    const updated = {
      ...target,
      fullName: updatedName,
      isActive:
        dto.isActive ?? target.tenantMemberships?.[0]?.isActive ?? target.isActive,
    };

    if (dto.isActive === false) {
      await this.authService.revokeTenantSessions(tenantId, targetUserId);
      // N1 review: a deactivated member's open notices close with their access.
      await this.notifications.retireForPerson(tenantId, targetUserId);
    }

    await this.audit.log({
      tenantId,
      actorUserId,
      eventName:
        dto.isActive === false
          ? "user.deactivated"
          : dto.isActive === true
            ? "user.reactivated"
            : "user.updated",
      entityName: "app_user",
      entityId: targetUserId,
      payload: { fullName: dto.fullName, isActive: dto.isActive },
    });

    if (dto.isActive === false || dto.isActive === true) {
      await this.notifications.notifyByPermission(
        tenantId,
        ACCESS_NOTIFICATION_PERMISSION,
        NotificationCategory.compliance,
        {
          severity: dto.isActive === false ? NotificationSeverity.warning : NotificationSeverity.info,
          title: `${updated.fullName} was ${dto.isActive === false ? "deactivated" : "reactivated"}`,
          actionHref: "/users",
          entityType: "app_user",
          entityId: targetUserId,
        },
        actorUserId,
      );
    }

    return updated;
  }

  /**
   * Removes a deactivated membership from this pharmacy while preserving the
   * global identity and any memberships it has in other pharmacies.
   */
  async deleteUser(
    tenantId: string,
    actorUserId: string,
    actorIsOwner: boolean,
    targetUserId: string,
  ) {
    const target = await this.prisma.appUser.findFirst({
      where: { id: targetUserId, tenantMemberships: { some: { tenantId } } },
      include: {
        tenantMemberships: { where: { tenantId }, select: { isActive: true } },
        userBranchRoles: { where: { tenantId }, select: { role: true } },
      },
    });
    if (!target) throw new NotFoundException("User not found");

    if (target.tenantMemberships?.[0]?.isActive ?? target.isActive) {
      throw new ForbiddenException("Deactivate this account before deleting it");
    }

    const targetIsOwner = target.userBranchRoles.some((r) => r.role === RoleName.owner);
    if (targetIsOwner && !actorIsOwner) {
      throw new ForbiddenException("Only an owner can delete another owner's account");
    }

    try {
      await this.prisma.$transaction([
        this.prisma.userBranchRole.deleteMany({ where: { tenantId, userId: targetUserId } }),
        this.prisma.tenantMembership.delete({
          where: { tenantId_userId: { tenantId, userId: targetUserId } },
        }),
      ]);
      await this.notifications.retireForPerson(tenantId, targetUserId);
    } catch (e: unknown) {
      const code = (e as { code?: string })?.code;
      if (code === "P2003") {
        throw new ConflictException(
          "This account has activity on record (sales, purchases, stock movements, audit history, etc.) and can't be permanently deleted — it stays deactivated instead.",
        );
      }
      throw e;
    }

    await this.audit.log({
      tenantId,
      actorUserId,
      eventName: "tenant_membership.removed",
      entityName: "tenant_membership",
      entityId: targetUserId,
      payload: { email: target.email },
    });

    await this.notifications.notifyByPermission(
      tenantId,
      ACCESS_NOTIFICATION_PERMISSION,
      NotificationCategory.compliance,
      {
        severity: NotificationSeverity.warning,
        title: `${target.fullName} (${target.email}) was removed from this pharmacy`,
        actionHref: "/users",
      },
      actorUserId,
    );

    return { ok: true };
  }

  /**
   * PIN lock/session state for the Manage Staff "Security" panel, plus the counters the person
   * has prepared (D-W5). A preparation is current only while it matches their PIN version: a
   * change or reset means each counter must be prepared again before it can unlock offline.
   */
  async getSecurity(tenantId: string, targetUserId: string) {
    const target = await this.prisma.appUser.findFirst({
      where: { id: targetUserId, tenantMemberships: { some: { tenantId } } },
      select: {
        posPinHash: true,
        failedPosPinAttempts: true,
        posPinLockedUntil: true,
        posPinLockouts: true,
        posPinVersion: true,
      },
    });
    if (!target) throw new NotFoundException("User not found");

    const now = new Date();
    const [sessions, preparations, counterSignIns, lastCounterSignIn] = await Promise.all([
      this.prisma.session.findMany({
        where: { tenantId, userId: targetUserId, revokedAt: null, expiresAt: { gt: now } },
        orderBy: { lastUsedAt: "desc" },
        select: { id: true, userAgent: true, ipAddress: true, lastUsedAt: true, createdAt: true },
      }),
      // Revoked or retired counters can't unlock anything, so they are not listed.
      this.prisma.terminalStaffPreparation.findMany({
        where: {
          tenantId,
          staffUserId: targetUserId,
          enrollment: { revokedAt: null, terminal: { retiredAt: null } },
        },
        orderBy: { preparedAt: "desc" },
        select: {
          terminalId: true,
          branchId: true,
          pinVersion: true,
          preparedAt: true,
          enrollment: {
            select: {
              terminal: { select: { label: true, branch: { select: { name: true } } } },
            },
          },
        },
      }),
      // W3 #65: counters they are signed in at right now (force logout ends these).
      this.prisma.terminalStaffSession.findMany({
        where: { tenantId, staffUserId: targetUserId, closedAt: null },
        orderBy: { openedAt: "desc" },
        select: {
          id: true,
          openedAt: true,
          counter: { select: { label: true, branch: { select: { name: true } } } },
        },
      }),
      // W3 #65: the last time they signed in at any counter, open or since ended.
      this.prisma.terminalStaffSession.findFirst({
        where: { tenantId, staffUserId: targetUserId },
        orderBy: { openedAt: "desc" },
        select: {
          openedAt: true,
          counter: { select: { label: true, branch: { select: { name: true } } } },
        },
      }),
    ]);

    const pinSet = Boolean(target.posPinHash);
    return {
      pin: {
        isSet: pinSet,
        isLocked: Boolean(target.posPinLockedUntil && target.posPinLockedUntil.getTime() > now.getTime()),
        lockedUntil: target.posPinLockedUntil,
        // Off until they sign in with their password; a reset here also ends it.
        switchedOff: target.posPinLockouts >= MAX_PIN_LOCKOUTS,
        failedAttempts: target.failedPosPinAttempts,
        version: target.posPinVersion,
      },
      preparedCounters: preparations.map((p) => ({
        terminalId: p.terminalId,
        branchId: p.branchId,
        branchName: p.enrollment.terminal.branch.name,
        counterLabel: p.enrollment.terminal.label,
        preparedAt: p.preparedAt,
        pinVersion: p.pinVersion,
        current: pinSet && p.pinVersion === target.posPinVersion,
      })),
      sessions,
      counterSessions: counterSignIns.map((c) => ({
        id: c.id,
        counterLabel: c.counter.label,
        branchName: c.counter.branch.name,
        signedInAt: c.openedAt,
      })),
      lastCounterSignIn: lastCounterSignIn
        ? {
            counterLabel: lastCounterSignIn.counter.label,
            branchName: lastCounterSignIn.counter.branch.name,
            signedInAt: lastCounterSignIn.openedAt,
          }
        : null,
    };
  }

  /**
   * Clears a staff member's POS till PIN so they can set a fresh one
   * themselves when they next sign in at a counter — this never sets a
   * new PIN on their behalf, only unlocks/clears, same as a password reset.
   */
  async resetPosPin(
    tenantId: string,
    actorUserId: string,
    actorIsOwner: boolean,
    targetUserId: string,
  ) {
    const target = await this.prisma.appUser.findFirst({
      where: { id: targetUserId, tenantMemberships: { some: { tenantId } } },
      include: { userBranchRoles: { where: { tenantId }, select: { role: true } } },
    });
    if (!target) throw new NotFoundException("User not found");

    const targetIsOwner = target.userBranchRoles.some((r) => r.role === RoleName.owner);
    if (targetIsOwner && !actorIsOwner) {
      throw new ForbiddenException("Only an owner can modify another owner's account");
    }

    // tenant-scope: verified-parent — target was resolved through this tenant membership.
    await this.prisma.appUser.update({
      where: { id: targetUserId },
      data: {
        posPinHash: null,
        failedPosPinAttempts: 0,
        posPinLockedUntil: null,
        posPinLockouts: 0,
        posPinVersion: { increment: 1 },
      },
    });

    await this.audit.log({
      tenantId,
      actorUserId,
      eventName: "user.pos_pin.admin_reset",
      entityName: "app_user",
      entityId: targetUserId,
    });

    return { reset: true };
  }

  /** Signs a staff member out of every device and counter immediately. */
  async forceLogout(
    tenantId: string,
    actorUserId: string,
    actorIsOwner: boolean,
    targetUserId: string,
  ) {
    const target = await this.prisma.appUser.findFirst({
      where: { id: targetUserId, tenantMemberships: { some: { tenantId } } },
      include: { userBranchRoles: { where: { tenantId }, select: { role: true } } },
    });
    if (!target) throw new NotFoundException("User not found");

    const targetIsOwner = target.userBranchRoles.some((r) => r.role === RoleName.owner);
    if (targetIsOwner && !actorIsOwner) {
      throw new ForbiddenException("Only an owner can modify another owner's account");
    }

    // W3 #65: this also ends their counter sign-ins; those counters lock until someone signs in.
    const { counterSessionsEnded } = await this.authService.revokeTenantSessions(tenantId, targetUserId);

    await this.audit.log({
      tenantId,
      actorUserId,
      eventName: "user.sessions.force_logout",
      entityName: "app_user",
      entityId: targetUserId,
      payload: { counterSessionsEnded },
    });

    return { ok: true, counterSessionsEnded };
  }
}
