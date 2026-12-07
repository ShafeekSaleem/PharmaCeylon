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

/** Every team label; see `ownerLabelsForTeamWork` for why a custom role gets all of them. */
const ALL_TEAM_OWNER_LABELS: readonly string[] = TEAM_OWNER_LABELS[RoleName.manager]!;

/**
 * Distinct `owner` strings eligible for the Team group for this viewer's roles at the branch.
 *
 * A tenant-defined (custom) role has its own key, which no built-in mapping names, so it used to
 * get no Team group at all (W3 #65 / W11 #145). Every Daily work source is already gated by the
 * permissions the viewer holds at the branch, so a row a custom role can see is one its
 * permissions let it act on: it gets every label, and its permissions narrow the rows.
 */
export function ownerLabelsForTeamWork(roleKeys: readonly string[] | undefined): string[] {
  const labels = new Set<string>();
  for (const key of roleKeys ?? []) {
    for (const label of TEAM_OWNER_LABELS[key] ?? ALL_TEAM_OWNER_LABELS) labels.add(label);
  }
  return [...labels];
}
