import { formatDayMonth, formatDisplayTime } from "@pharmaceylon/shared";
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

/** Someone not seen for this many days is flagged on the list, as on the board. */
export const STALE_AFTER_DAYS = 30;

/**
 * "8 Dec, 10:42" within the last week, "2 Nov" before that (flagged once a month old), or
 * "Never signed in" (#365). Null when the API predates the field.
 */
export function lastActiveLine(
  row: AdminUser,
  now: Date = new Date(),
): { label: string; stale: boolean } | null {
  if (row.lastActiveAt === undefined) return null;
  if (row.lastActiveAt === null) return { label: "Never signed in", stale: false };
  const at = new Date(row.lastActiveAt);
  const days = (now.getTime() - at.getTime()) / 86_400_000;
  const label = days < 7 ? `${formatDayMonth(at)}, ${formatDisplayTime(at)}` : formatDayMonth(at);
  return { label, stale: days >= STALE_AFTER_DAYS };
}

const PIN_LABELS: Record<NonNullable<AdminUser["counterPin"]>, { label: string; tone: "ok" | "muted" | "warn" }> = {
  set: { label: "Counter PIN set", tone: "ok" },
  none: { label: "No PIN yet", tone: "muted" },
  locked: { label: "PIN locked for now", tone: "warn" },
  off: { label: "PIN off · needs password sign-in", tone: "warn" },
};

/** The "At the counter" cell (#365); null when the API predates the field. */
export function counterPinLine(row: AdminUser) {
  return row.counterPin ? PIN_LABELS[row.counterPin] : null;
}
