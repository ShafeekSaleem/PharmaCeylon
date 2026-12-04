import { RoleName } from "@prisma/client";

/** Owner labels on unassigned rows that count as team work for these branch roles (SPEC §4 My work / Team). */
const TEAM_OWNER_LABELS: Readonly<Record<string, readonly string[]>> = {
  [RoleName.owner]: [
    "Branch approvers",
    "Branch reviewers",
    "Branch managers",
    "Receiving team",
    "Dispatch team",
    "Returns team",
    "Counter team",
    "Stock team",
  ],
  [RoleName.manager]: [
    "Branch approvers",
    "Branch reviewers",
    "Branch managers",
    "Receiving team",
    "Dispatch team",
    "Returns team",
    "Counter team",
    "Stock team",
  ],
  [RoleName.pharmacist]: ["Counter team", "Stock team", "Receiving team"],
  [RoleName.cashier]: ["Counter team", "Receiving team"],
  [RoleName.inventory_clerk]: ["Stock team", "Receiving team", "Dispatch team"],
};

/** Distinct `owner` strings eligible for the Team group for this viewer's roles at the branch. */
export function ownerLabelsForTeamWork(roleKeys: readonly string[] | undefined): string[] {
  const labels = new Set<string>();
  for (const key of roleKeys ?? []) {
    for (const label of TEAM_OWNER_LABELS[key] ?? []) labels.add(label);
  }
  return [...labels];
}