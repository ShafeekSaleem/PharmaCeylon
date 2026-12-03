import { ForbiddenException } from "@nestjs/common";
import { RoleName } from "@prisma/client";
import type { DailyWorkNotIncludedBranch } from "@pharmaceylon/shared";
import type { BranchRole, RequestUser } from "../security/interfaces/authenticated-request.interface";

/**
 * Cross-branch overview merge includes a branch when the user holds **any**
 * owner or manager assignment on that branch (duplicate rows on one branch
 * do not change the decision). Pharmacist/cashier/inventory_clerk/custom-only
 * branches appear once in notIncluded.
 */
export function branchRoleIncludedInOverview(role: RoleName): boolean {
  return role === RoleName.owner || role === RoleName.manager;
}

export function rolesOnBranch(user: RequestUser, branchId: string): BranchRole[] {
  return user.branchRoles.filter((entry) => entry.branchId === branchId);
}

export function branchIncludedInOverview(user: RequestUser, branchId: string): boolean {
  return rolesOnBranch(user, branchId).some((entry) =>
    branchRoleIncludedInOverview(entry.role),
  );
}

export function distinctOverviewBranchIds(user: RequestUser): string[] {
  const ids = new Set<string>();
  for (const entry of user.branchRoles) {
    if (branchRoleIncludedInOverview(entry.role)) ids.add(entry.branchId);
  }
  return [...ids];
}

export function distinctManagerBranchIds(user: RequestUser): string[] {
  const ids = new Set<string>();
  for (const entry of user.branchRoles) {
    if (entry.role === RoleName.manager) ids.add(entry.branchId);
  }
  return [...ids];
}

export function assertDailyWorkBranchesScopeEligible(user: RequestUser): void {
  const isOwner = user.branchRoles.some((entry) => entry.role === RoleName.owner);
  if (!isOwner && distinctManagerBranchIds(user).length < 2) {
    throw new ForbiddenException("Cross-branch daily work is not available for your role");
  }
  if (distinctOverviewBranchIds(user).length < 2) {
    throw new ForbiddenException(
      "Cross-branch daily work needs at least two branches you can read",
    );
  }
}

function roleLabel(role: RoleName): string {
  return role === RoleName.custom ? "custom" : role;
}

export function notIncludedBranch(
  branchId: string,
  branchName: string,
  roles: readonly RoleName[],
): DailyWorkNotIncludedBranch {
  const labels = [...new Set(roles.map(roleLabel))].sort((a, b) => a.localeCompare(b));
  const displayRole = labels.length === 1 ? labels[0]! : labels.join(", ");
  const hasCashier = roles.includes(RoleName.cashier);
  return {
    branchId,
    branchName,
    role: displayRole,
    reason: hasCashier
      ? "Cashiers can use Daily work at one branch; the overview is for owners and managers."
      : "Daily work overview includes only branches where you are an owner or manager.",
  };
}

export function buildNotIncludedBranches(
  user: RequestUser,
  tenantBranchIds: Set<string>,
  branchNames: Map<string, string>,
): DailyWorkNotIncludedBranch[] {
  const byBranch = new Map<string, RoleName[]>();
  for (const entry of user.branchRoles) {
    if (!tenantBranchIds.has(entry.branchId)) continue;
    const current = byBranch.get(entry.branchId) ?? [];
    current.push(entry.role);
    byBranch.set(entry.branchId, current);
  }
  return [...byBranch.entries()]
    .filter(([, roles]) => !roles.some((role) => branchRoleIncludedInOverview(role)))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([branchId, roles]) =>
      notIncludedBranch(
        branchId,
        branchNames.get(branchId) ?? "Branch",
        roles.sort((a, b) => String(a).localeCompare(String(b))),
      ),
    );
}

/** Branch ids the user may request, in stable order, optionally narrowed by `branchIds`. */
export function resolveBranchScope(
  user: RequestUser,
  tenantBranchIds: Set<string>,
  requestedIds?: string[],
): { included: string[]; ignored: string[] } {
  const roleBranches = [...new Set(user.branchRoles.map((entry) => entry.branchId))];
  const allowed = new Set(roleBranches.filter((id) => tenantBranchIds.has(id)));
  if (!requestedIds?.length) {
    return { included: [...allowed], ignored: [] };
  }
  const included: string[] = [];
  const ignored: string[] = [];
  for (const id of requestedIds) {
    if (!tenantBranchIds.has(id)) {
      ignored.push(id);
      continue;
    }
    if (!allowed.has(id)) {
      ignored.push(id);
      continue;
    }
    included.push(id);
  }
  return { included, ignored };
}