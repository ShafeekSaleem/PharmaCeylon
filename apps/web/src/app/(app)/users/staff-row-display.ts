import type { AdminUser } from "./types";
import { roleDisplayName } from "./utils";

/** The person's role names, once each, in the order they were granted ("Cashier, Pharmacist"). */
export function staffRoles(row: AdminUser): string {
  const names = [...new Set(row.userBranchRoles.map((m) => roleDisplayName(m)))];
  return names.length ? names.join(", ") : "No role yet";
}

/** "All 3 branches", one branch name, or the first one and how many more. */
export function staffBranches(
  row: AdminUser,
  branchName: (id: string) => string | undefined,
  branchCount: number,
): { main: string; sub: string | null } {
  const ids = [...new Set(row.userBranchRoles.map((m) => m.branchId))];
  if (ids.length === 0) return { main: "No branch", sub: null };
  if (branchCount > 1 && ids.length === branchCount) return { main: `All ${branchCount} branches`, sub: null };
  const names = ids.map((id) => branchName(id) ?? "Branch");
  if (names.length === 1) return { main: names[0], sub: null };
  return { main: names[0], sub: names.slice(1).join(", ") };
}

export type StaffChip = "all" | "owners-managers" | "pharmacist" | "cashier" | "inventory_clerk" | "inactive";
