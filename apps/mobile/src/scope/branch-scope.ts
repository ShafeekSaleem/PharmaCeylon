import { canSeeAllBranches, type BranchRoleEntry } from "@pharmaceylon/shared";
import type { WorkSource } from "../api/dashboard";
import type { TenantBranch } from "../api/permissions";
import { shellWords as words } from "../i18n/shell.words";
import { t } from "../i18n/words";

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
    options.unshift({
      scope: ALL_BRANCHES,
      label: t(words.allBranchesCount, { count: branches.length }),
    });
  }
  return options;
}

export function scopeLabel(scope: BranchScope, branches: readonly TenantBranch[]): string {
  if (scope === ALL_BRANCHES) return t(words.allBranchesCount, { count: branches.length });
  return branches.find((branch) => branch.id === scope)?.name ?? t(words.branchFallback);
}

const OVERVIEW_ROLES: ReadonlySet<string> = new Set(["owner", "manager"]);

/**
 * The branches "All branches" covers: those where the person is an owner or a manager, as on the
 * web's All branches overview and the API's `scope=branches`. A lower role elsewhere leaves that
 * branch out.
 */
export function overviewBranches(
  branches: readonly TenantBranch[],
  branchRoles: readonly BranchRoleEntry[],
): TenantBranch[] {
  const ids = new Set(
    branchRoles.filter((entry) => OVERVIEW_ROLES.has(entry.role)).map((entry) => entry.branchId),
  );
  return branches.filter((branch) => ids.has(branch.id));
}

/** Where Daily work comes from for a scope, or `null` while nothing can be asked. */
export function workSourceFor(
  scope: BranchScope | null,
  branches: readonly TenantBranch[],
  branchRoles: readonly BranchRoleEntry[],
): WorkSource | null {
  if (!scope) return null;
  if (scope !== ALL_BRANCHES) return { kind: "branch", branchId: scope };
  const via = overviewBranches(branches, branchRoles)[0];
  return via ? { kind: "overview", via: via.id } : null;
}
