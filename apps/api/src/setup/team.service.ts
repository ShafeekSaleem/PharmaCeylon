import { Injectable, NotFoundException } from "@nestjs/common";
import { RoleName } from "@prisma/client";
import type { TeamPerson, TeamView } from "@pharmaceylon/shared";
import { AuditService } from "../audit/audit.service";
import { PrismaService } from "../prisma/prisma.service";
import { counterEvidence } from "../terminals/counter-evidence";

const ROLE_LABELS: Record<string, string> = {
  owner: "Owner",
  manager: "Manager",
  pharmacist: "Pharmacist",
  cashier: "Cashier",
  inventory_clerk: "Inventory clerk",
};

export type TeamState = {
  view: Omit<TeamView, "people"> & { people: TeamPerson[] };
  /** People with a role here other than owner. */
  staffCount: number;
  /** Invitations for this branch still waiting to be accepted (expired included). */
  waitingCount: number;
  complete: boolean;
};

/**
 * OB1 B4: who works at a branch, from roles and open invitations, and whether the team step is
 * done. Invitations themselves are sent through the existing `POST /admin/users/invitations`.
 */
@Injectable()
export class TeamSetupService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async state(
    tenantId: string,
    branchId: string,
    viewerUserId: string | null = null,
  ): Promise<TeamState> {
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, tenantId },
      select: { id: true, name: true, worksAloneAt: true },
    });
    if (!branch) throw new NotFoundException("Branch not found");
    const now = new Date();
    const [roles, invitations, evidence] = await Promise.all([
      this.prisma.userBranchRole.findMany({
        where: {
          tenantId,
          branchId,
          user: {
            isActive: true,
            tenantMemberships: { some: { tenantId, isActive: true } },
          },
        },
        orderBy: { createdAt: "asc" },
        select: {
          role: true,
          roleRef: { select: { name: true } },
          user: {
            select: { id: true, fullName: true, email: true, phone: true },
          },
        },
      }),
      this.prisma.staffInvitation.findMany({
        where: {
          tenantId,
          acceptedAt: null,
          revokedAt: null,
          roles: { some: { branchId } },
        },
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          fullName: true,
          email: true,
          phone: true,
          expiresAt: true,
          roles: {
            where: { branchId },
            select: { role: true, roleRef: { select: { name: true } } },
          },
        },
      }),
      counterEvidence(this.prisma, tenantId, branchId),
    ]);

    const prepared = new Set(evidence.preparedStaffIds);
    const byUser = new Map<string, TeamPerson & { isOwner: boolean }>();
    for (const entry of roles) {
      const label =
        entry.roleRef?.name ?? ROLE_LABELS[entry.role] ?? entry.role;
      const existing = byUser.get(entry.user.id);
      if (existing) {
        if (!existing.roleLabel.includes(label))
          existing.roleLabel = `${existing.roleLabel}, ${label}`;
        existing.isOwner ||= entry.role === RoleName.owner;
        continue;
      }
      const isOwner = entry.role === RoleName.owner;
      byUser.set(entry.user.id, {
        key: `user:${entry.user.id}`,
        userId: entry.user.id,
        invitationId: null,
        name: entry.user.fullName,
        email: entry.user.email,
        phone: entry.user.phone,
        roleLabel: label,
        status: entry.user.id === viewerUserId ? "you" : "accepted",
        counterReady: prepared.has(entry.user.id),
        isOwner,
      });
    }
    const members = [...byUser.values()];
    const invited: TeamPerson[] = invitations.map((invite) => ({
      key: `invite:${invite.id}`,
      userId: null,
      invitationId: invite.id,
      name: invite.fullName,
      email: invite.email,
      phone: invite.phone,
      roleLabel:
        invite.roles
          .map((r) => r.roleRef?.name ?? ROLE_LABELS[r.role] ?? r.role)
          .join(", ") || "No role here",
      status: invite.expiresAt <= now ? "expired" : "invited",
      counterReady: false,
    }));

    const staff = members.filter((m) => !m.isOwner);
    const sellers = [...staff, ...invited];
    const counterReady = staff.filter((m) => m.counterReady).length;
    const worksAlone = branch.worksAloneAt !== null;
    const complete = worksAlone || (staff.length > 0 && invited.length === 0);
    return {
      view: {
        branchId: branch.id,
        branchName: branch.name,
        worksAlone,
        people: [
          ...members.map(({ isOwner: _owner, ...person }) => {
            void _owner;
            return person;
          }),
          ...invited,
        ],
        counterReady,
        counterTotal: sellers.length,
      },
      staffCount: staff.length,
      waitingCount: invited.length,
      complete,
    };
  }

  async view(tenantId: string, branchId: string, userId: string) {
    return (await this.state(tenantId, branchId, userId)).view;
  }

  /** "I work alone at this branch", or taking it back. */
  async setWorksAlone(
    tenantId: string,
    branchId: string,
    userId: string,
    alone: boolean,
  ): Promise<TeamView> {
    const result = await this.prisma.branch.updateMany({
      where: { id: branchId, tenantId },
      data: { worksAloneAt: alone ? new Date() : null },
    });
    if (result.count === 0) throw new NotFoundException("Branch not found");
    await this.audit.log({
      tenantId,
      branchId,
      actorUserId: userId,
      eventName: alone
        ? "onboarding.works_alone"
        : "onboarding.works_alone_undone",
      entityName: "branch",
      entityId: branchId,
    });
    return this.view(tenantId, branchId, userId);
  }
}
