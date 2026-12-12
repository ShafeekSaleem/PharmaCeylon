import { canSeeAllBranches } from "@pharmaceylon/shared";
import type { BranchRole } from "@/lib/auth-types";

/** Whether the top-bar branch menu should offer My branches (W11 #145 phase 2). The rule lives in
 *  `@pharmaceylon/shared` so the phone app's "All branches" (M2 #398) follows the same one. */
export function isDailyWorkBranchesOverviewEligible(
  branchRoles: BranchRole[] | undefined,
): boolean {
  return canSeeAllBranches(branchRoles);
}
