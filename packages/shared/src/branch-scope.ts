/**
 * Who may look at all their branches at once (W11 #145 phase 2, shared with the phone app in
 * M2 #398): an owner, or a manager of two or more branches, who holds owner or manager at two or
 * more branches in all. Anyone else works one branch at a time.
 */
export type BranchRoleEntry = { branchId: string; role: string };

const OVERVIEW_ROLES: ReadonlySet<string> = new Set(["owner", "manager"]);

function distinctBranchIds(
  branchRoles: readonly BranchRoleEntry[],
  include: (role: string) => boolean,
): string[] {
  const ids = new Set<string>();
  for (const entry of branchRoles) {
    if (include(entry.role)) ids.add(entry.branchId);
  }
  return [...ids];
}

export function canSeeAllBranches(branchRoles: readonly BranchRoleEntry[] | undefined): boolean {
  if (!branchRoles?.length) return false;
  const isOwner = branchRoles.some((entry) => entry.role === "owner");
  if (!isOwner && distinctBranchIds(branchRoles, (role) => role === "manager").length < 2) {
    return false;
  }
  return distinctBranchIds(branchRoles, (role) => OVERVIEW_ROLES.has(role)).length >= 2;
}
