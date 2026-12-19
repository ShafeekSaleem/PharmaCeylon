import { Injectable } from "@nestjs/common";
import { RoleName } from "@prisma/client";
import type { OwnerTeam, OwnerTeamBranch, OwnerTeamCounter } from "@pharmaceylon/shared";
import { activeMemberIds } from "../../notifications/notification-members";
import { PrismaService } from "../../prisma/prisma.service";
import { AccessService } from "../../security/access.service";
import type { RequestUser } from "../../security/interfaces/authenticated-request.interface";
import { assertOwnerOrManager, ownerBranches } from "../owner-scope";

const ROLE_WORDS: Record<string, string> = {
  owner: "Owner",
  manager: "Manager",
  pharmacist: "Pharmacist",
  cashier: "Cashier",
  inventory_clerk: "Inventory clerk",
};

/**
 * Phone plan Phase 3 item 3: who is working, per branch where the caller is owner or manager
 * and holds `users.view` (the web's Users page): who is signed in at each counter now, everyone
 * with a role there and how many browsers and phones are signed in as them, and staff invited
 * but not joined yet. Signing someone out goes through the web's own route, which checks again.
 */
@Injectable()
export class OwnerTeamService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
  ) {}

  async read(user: RequestUser, pickedBranchId: string | null, now: Date = new Date()): Promise<OwnerTeam> {
    assertOwnerOrManager(user);
    const callerIsOwner = user.branchRoles.some((entry) => entry.role === RoleName.owner);
    const branches: OwnerTeamBranch[] = [];
    for (const branch of await ownerBranches(this.prisma, user, pickedBranchId)) {
      const actor = await this.access.resolve(user, branch.id);
      if (!actor.has("users.view")) continue;
      branches.push(
        await this.readBranch(user, branch, actor.has("users.manage"), callerIsOwner, now),
      );
    }
    return { asOf: now.toISOString(), branches };
  }

  private async readBranch(
    user: RequestUser,
    branch: { id: string; name: string },
    mayManage: boolean,
    callerIsOwner: boolean,
    now: Date,
  ): Promise<OwnerTeamBranch> {
    const tenantId = user.tenantId;
    const [roles, counterSessions, invitations] = await Promise.all([
      this.prisma.userBranchRole.findMany({
        where: { tenantId, branchId: branch.id, user: { isActive: true } },
        select: {
          userId: true,
          role: true,
          roleRef: { select: { name: true } },
          user: { select: { fullName: true } },
        },
      }),
      this.prisma.terminalStaffSession.findMany({
        where: { tenantId, branchId: branch.id, closedAt: null },
        select: { staffUserId: true, registerId: true, openedAt: true },
        orderBy: { openedAt: "asc" },
      }),
      this.prisma.staffInvitation.findMany({
        where: {
          tenantId,
          acceptedAt: null,
          revokedAt: null,
          expiresAt: { gt: now },
          roles: { some: { branchId: branch.id } },
        },
        select: {
          id: true,
          fullName: true,
          createdAt: true,
          expiresAt: true,
          roles: { where: { branchId: branch.id }, select: { role: true, roleRef: { select: { name: true } } } },
        },
        orderBy: { createdAt: "desc" },
      }),
    ]);
    const userIds = [...new Set(roles.map((row) => row.userId))];
    const [active, devices, counters] = await Promise.all([
      activeMemberIds(this.prisma, tenantId, userIds),
      userIds.length
        ? this.prisma.session.groupBy({
            by: ["userId"],
            where: {
              tenantId,
              userId: { in: userIds },
              revokedAt: null,
              expiresAt: { gt: now },
              counterSessionId: null,
            },
            _count: { _all: true },
          })
        : [],
      this.prisma.terminalCounter.findMany({
        where: { tenantId, branchId: branch.id, isActive: true },
        select: { id: true, label: true },
        orderBy: { label: "asc" },
      }),
    ]);
    const deviceCount = new Map(devices.map((row) => [row.userId, row._count._all]));
    const names = new Map(roles.map((row) => [row.userId, row.user.fullName]));
    const counterName = new Map(counters.map((counter) => [counter.id, counter.label]));

    const byCounter = new Map<string, OwnerTeamCounter>(
      counters.map((counter) => [
        counter.id,
        { counterId: counter.id, counterName: counter.label, people: [] },
      ]),
    );
    const atCounter = new Map<string, string>();
    for (const session of counterSessions) {
      const counter = byCounter.get(session.registerId);
      if (!counter) continue;
      counter.people.push({
        userId: session.staffUserId,
        name: names.get(session.staffUserId) ?? "Someone",
        since: session.openedAt.toISOString(),
      });
      atCounter.set(session.staffUserId, counterName.get(session.registerId) ?? "a counter");
    }

    const members = userIds
      .filter((id) => active.has(id))
      .map((userId) => {
        const mine = roles.filter((row) => row.userId === userId);
        const isOwner = mine.some((row) => row.role === RoleName.owner);
        return {
          userId,
          name: names.get(userId) ?? "",
          roles: mine.map((row) => roleWord(row.role, row.roleRef?.name)),
          atCounter: atCounter.get(userId) ?? null,
          devices: deviceCount.get(userId) ?? 0,
          canSignOut: mayManage && userId !== user.userId && (!isOwner || callerIsOwner),
        };
      })
      .sort(
        (a, b) =>
          Number(b.atCounter !== null) - Number(a.atCounter !== null) || a.name.localeCompare(b.name),
      );

    return {
      branchId: branch.id,
      name: branch.name,
      counters: [...byCounter.values()],
      members,
      invitations: invitations.map((invite) => ({
        id: invite.id,
        name: invite.fullName,
        roles: invite.roles.map((row) => roleWord(row.role, row.roleRef?.name)),
        invitedAt: invite.createdAt.toISOString(),
        expiresAt: invite.expiresAt.toISOString(),
      })),
    };
  }
}

function roleWord(role: RoleName, customName: string | undefined | null): string {
  if (role === RoleName.custom) return customName ?? "Custom role";
  return ROLE_WORDS[role] ?? role;
}
