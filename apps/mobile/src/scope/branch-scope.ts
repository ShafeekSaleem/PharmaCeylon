import { canSeeAllBranches, type BranchRoleEntry } from "@pharmaceylon/shared";
import type { TenantBranch } from "../api/permissions";

/**
 * The branch scope picked at the top of each tab (M2 #398 Phase 1): one branch, or "All
 * branches" for an owner or a manager of two or more branches, the same rule as the web's
 * My branches. "All branches" sends no `x-branch-id`, which the API reads as every branch the
 * person holds a role at.
 */
export const ALL_BRANCHES = "all";
export type BranchScope = typeof ALL_BRANCHES | (string & {});

export function resolveScope(
  saved: string | null,
  branches: readonly TenantBranch[],
  branchRoles: readonly BranchRoleEntry[],
): BranchScope {
  const allowAll = canSeeAllBranches(branchRoles) && branches.length >= 2;
  if (saved === ALL_BRANCHES && allowAll) return ALL_BRANCHES;
  if (saved && branches.some((branch) => branch.id === saved)) return saved;
  if (allowAll) return ALL_BRANCHES;
  return branches[0]?.id ?? ALL_BRANCHES;
}

/** The `x-branch-id` for a scope: `null` for "All branches". */
export function scopeBranchId(scope: BranchScope): string | null {
  return scope === ALL_BRANCHES ? null : scope;
}

export type ScopeOption = { scope: BranchScope; label: string };

/** "All branches · 3" first where allowed, then each branch by name. */
export function scopeOptions(
  branches: readonly TenantBranch[],
  branchRoles: readonly BranchRoleEntry[],
): ScopeOption[] {
  const options: ScopeOption[] = branches.map((branch) => ({
    scope: branch.id,
    label: branch.name,
  }));
  if (canSeeAllBranches(branchRoles) && branches.length >= 2) {
    options.unshift({ scope: ALL_BRANCHES, label: `All branches · ${branches.length}` });
  }
  return options;
}

export function scopeLabel(scope: BranchScope, branches: readonly TenantBranch[]): string {
  if (scope === ALL_BRANCHES) return `All branches · ${branches.length}`;
  return branches.find((branch) => branch.id === scope)?.name ?? "Branch";
}
