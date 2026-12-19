import { ForbiddenException } from "@nestjs/common";
import { RoleName } from "@prisma/client";
import type { PrismaService } from "../prisma/prisma.service";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";

/**
 * Phone app plan, Phase 3: whose branches the owner features read. The phone app is for owners
 * and managers only (the API refuses anyone else at sign-in); these reads go further and look
 * only at branches where the caller is the owner or a manager, whatever else their roles allow.
 */
export function ownerManagerBranchIds(user: Pick<RequestUser, "branchRoles">): string[] {
  const ids: string[] = [];
  for (const entry of user.branchRoles) {
    if (entry.role !== RoleName.owner && entry.role !== RoleName.manager) continue;
    if (!ids.includes(entry.branchId)) ids.push(entry.branchId);
  }
  return ids;
}

export function isOwnerAnywhere(user: Pick<RequestUser, "branchRoles">): boolean {
  return user.branchRoles.some((entry) => entry.role === RoleName.owner);
}

export function assertOwnerOrManager(user: Pick<RequestUser, "branchRoles">): void {
  if (ownerManagerBranchIds(user).length === 0) {
    throw new ForbiddenException("Only owners and managers can see this.");
  }
}

export function assertOwner(user: Pick<RequestUser, "branchRoles">): void {
  if (!isOwnerAnywhere(user)) throw new ForbiddenException("Only owners can see this.");
}

/**
 * The active branches among the caller's owner and manager branches, by name. `only` narrows to
 * one branch (an `x-branch-id` the caller picked); a branch outside theirs is left out.
 */
export async function ownerBranches(
  prisma: Pick<PrismaService, "branch">,
  user: Pick<RequestUser, "tenantId" | "branchRoles">,
  only?: string | null,
): Promise<{ id: string; name: string; timezone: string }[]> {
  const ids = ownerManagerBranchIds(user).filter((id) => !only || id === only);
  if (ids.length === 0) return [];
  return prisma.branch.findMany({
    where: { tenantId: user.tenantId, id: { in: ids }, isActive: true },
    select: { id: true, name: true, timezone: true },
    orderBy: { name: "asc" },
  });
}
