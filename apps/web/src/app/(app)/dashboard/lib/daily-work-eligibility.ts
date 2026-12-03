import type { BranchRole } from "@/lib/auth-types";

const OVERVIEW_ROLES = new Set(["owner", "manager"]);

function distinctBranchIds(
  branchRoles: BranchRole[],
  role: string,
): string[] {
  const ids = new Set<string>();
  for (const entry of branchRoles) {
    if (entry.role === role) ids.add(entry.branchId);
  }
  return [...ids];
}

function distinctOverviewBranchIds(branchRoles: BranchRole[]): string[] {
  const ids = new Set<string>();
  for (const entry of branchRoles) {
    if (OVERVIEW_ROLES.has(entry.role)) ids.add(entry.branchId);
  }
  return [...ids];
}

/** Whether the top-bar branch menu should offer My branches (W11 #145 phase 2). */
export function isDailyWorkBranchesOverviewEligible(
  branchRoles: BranchRole[] | undefined,
): boolean {
  if (!branchRoles?.length) return false;
  const isOwner = branchRoles.some((entry) => entry.role === "owner");
  if (!isOwner && distinctBranchIds(branchRoles, "manager").length < 2) {
    return false;
  }
  return distinctOverviewBranchIds(branchRoles).length >= 2;
}