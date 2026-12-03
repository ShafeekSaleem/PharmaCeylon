import { ForbiddenException } from "@nestjs/common";
import { RoleName } from "@prisma/client";
import type { DailyWorkNotIncludedBranch } from "@pharmaceylon/shared";
import type { BranchRole, RequestUser } from "../security/interfaces/authenticated-request.interface";

/**
 * Cross-branch overview merge includes only branches where the user holds owner or manager.
 * Built-in pharmacist/cashier/inventory_clerk and tenant `custom` roles stay in notIncluded:
 * they may still use single-branch Daily work, but their queue is not merged here.
 */
export function branchRoleIncludedInOverview(role: RoleName): boolean {
  return role === RoleName.owner || role === RoleName.manager;
}

export function roleOnBranch(user: RequestUser, branchId: string): BranchRole | undefined {
  return user.branchRoles.find((entry) => entry.branchId === branchId);
}

export function assertDailyWorkBranchesScopeEligible(user: RequestUser): void {
  const isOwner = user.branchRoles.some((entry) => entry.role === RoleName.owner);
  const managerBranches = new Set(
    user.branchRoles.filter((entry) => entry.role === RoleName.manager).map((entry) => entry.branchId),
  );
  if (!isOwner && managerBranches.size < 2) {
    throw new ForbiddenException("Cross-branch daily work is not available for your role");
  }
  const overviewBranches = user.branchRoles.filter((entry) =>
    branchRoleIncludedInOverview(entry.role),
  );
  if (overviewBranches.length < 2) {
    throw new ForbiddenException(
      "Cross-branch daily work needs at least two branches you can read",
    );
  }
}

export function notIncludedBranch(
  branchId: string,
  branchName: string,
  role: RoleName | string,
): DailyWorkNotIncludedBranch {
  const label = role === RoleName.custom ? "custom" : role;
  return {
    branchId,
    branchName,
    role: label,
    reason:
      role === RoleName.cashier
        ? "Cashiers can use Daily work at one branch; the overview is for owners and managers."
        : "Daily work overview includes only branches where you are an owner or manager.",
  };
}

/** Branch ids the user may request, in stable order, optionally narrowed by `branchIds`. */
export function resolveBranchScope(
  user: RequestUser,
  tenantBranchIds: Set<string>,
  requestedIds?: string[],
): { included: string[]; ignored: string[] } {
  const roleBranches = user.branchRoles.map((entry) => entry.branchId);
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