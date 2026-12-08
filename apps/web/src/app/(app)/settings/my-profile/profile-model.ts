import type { BranchRole } from "@/lib/auth-types";
import type { TenantBranch } from "@/lib/auth-client";
import type { MyProfile } from "./types";

export function splitName(fullName: string): { first: string; last: string } {
  const trimmed = fullName.trim();
  const idx = trimmed.indexOf(" ");
  if (idx === -1) return { first: trimmed, last: "" };
  return { first: trimmed.slice(0, idx), last: trimmed.slice(idx + 1) };
}

/** The fields that differ from what is saved, in plain words, for the Save bar. */
export function profileChanges(
  saved: MyProfile,
  draft: { firstName: string; lastName: string; phone: string },
): string[] {
  const { first, last } = splitName(saved.fullName);
  const out: string[] = [];
  if (draft.firstName.trim() !== first) out.push("first name");
  if (draft.lastName.trim() !== last) out.push("last name");
  if (draft.phone.trim() !== (saved.phone ?? "")) out.push("phone");
  return out;
}

/** "Every branch" for an owner, otherwise the branch names, in the order the pharmacy lists them. */
export function branchSummary(
  isOwner: boolean,
  branchRoles: BranchRole[],
  branches: TenantBranch[] | null,
): string {
  if (isOwner) return "Every branch";
  const ids = new Set(branchRoles.map((r) => r.branchId));
  if (ids.size === 0) return "No branch yet";
  if (!branches) return `${ids.size} branch${ids.size === 1 ? "" : "es"}`;
  const names = branches.filter((b) => ids.has(b.id)).map((b) => b.name);
  return names.length ? names.join(" · ") : `${ids.size} branch${ids.size === 1 ? "" : "es"}`;
}
