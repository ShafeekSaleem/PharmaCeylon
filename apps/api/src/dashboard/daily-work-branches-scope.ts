import { ForbiddenException } from "@nestjs/common";
import { RoleName } from "@prisma/client";
import type { DailyWorkNotIncludedBranch } from "@pharmaceylon/shared";
import type { BranchRole, RequestUser } from "../security/interfaces/authenticated-request.interface";

/** Branches merged into overview rows and summary totals (spec: e.g. cashier is too low). */
export function branchTooLowForDailyWorkOverview(role: RoleName): boolean {
  return role === RoleName.cashier;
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
  const readable = user.branchRoles.filter(
    (entry) => !branchTooLowForDailyWorkOverview(entry.role),
  );
  if (readable.length < 2) {
    throw new ForbiddenException(
      "Cross-branch daily work needs at least two branches you can read",
    );
  }
}

export function notIncludedBranch(
  branchId: string,
  branchName: string,
  role: RoleName,
): DailyWorkNotIncludedBranch {
  return {
    branchId,
    branchName,
    role,
    reason:
      role === RoleName.cashier
        ? "Cashiers can use Daily work at one branch; the overview is for owners and managers."
        : "Your role on this branch cannot read the Daily work overview.",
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