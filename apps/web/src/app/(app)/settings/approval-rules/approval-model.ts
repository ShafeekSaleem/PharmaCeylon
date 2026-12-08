import type { ApprovalRoleOption, TenantSettings } from "../lib/tenant-settings";

export const DEFAULT_THRESHOLDS = {
  approvalRequiredPurchaseOrderThreshold: 50000,
  approvalRequiredReturnThreshold: 5000,
  approvalRequiredWriteOffThreshold: 5000,
} as const;

export type ThresholdKey = keyof typeof DEFAULT_THRESHOLDS;

/** Who may approve their own documents, as the page offers it. "chosen" keeps any other mix,
 *  custom roles included, and shows a switch per role. */
export type SelfApprovalPreset = "owners_managers" | "owners" | "nobody" | "chosen";

export const SELF_APPROVAL_PRESETS: { key: Exclude<SelfApprovalPreset, "chosen">; label: string; roles: string[] }[] = [
  { key: "owners_managers", label: "Owners and managers", roles: ["owner", "manager"] },
  { key: "owners", label: "Owners only", roles: ["owner"] },
  { key: "nobody", label: "Nobody", roles: [] },
];

function sameSet(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((k) => b.includes(k));
}

export function presetFor(keys: string[]): SelfApprovalPreset {
  return SELF_APPROVAL_PRESETS.find((p) => sameSet(p.roles, keys))?.key ?? "chosen";
}

export function rolesFor(preset: Exclude<SelfApprovalPreset, "chosen">): string[] {
  return SELF_APPROVAL_PRESETS.find((p) => p.key === preset)?.roles ?? [];
}

/** "Owner, Manager and Senior clerk", for the chosen-roles option's description. */
export function roleNames(keys: string[], roles: ApprovalRoleOption[]): string {
  const names = keys.map((k) => roles.find((r) => r.key === k)?.name ?? k);
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

type Saved = Pick<
  TenantSettings,
  ThresholdKey | "approvalRequiredForBranchTransfers" | "selfApprovalRoleKeys"
>;

export function approvalChanges(saved: Saved, draft: Saved): string[] {
  const out: string[] = [];
  if (saved.approvalRequiredReturnThreshold !== draft.approvalRequiredReturnThreshold) out.push("refunds");
  if (saved.approvalRequiredWriteOffThreshold !== draft.approvalRequiredWriteOffThreshold) out.push("write-offs");
  if (saved.approvalRequiredPurchaseOrderThreshold !== draft.approvalRequiredPurchaseOrderThreshold)
    out.push("purchase orders");
  if (saved.approvalRequiredForBranchTransfers !== draft.approvalRequiredForBranchTransfers) out.push("transfers");
  if (!sameSet(saved.selfApprovalRoleKeys, draft.selfApprovalRoleKeys)) out.push("approving your own");
  return out;
}
