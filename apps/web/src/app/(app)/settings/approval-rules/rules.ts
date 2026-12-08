import type { TenantSettings } from "../lib/tenant-settings";

/**
 * The rules the Approval Rules page shows, in its order. The settings home counts how many are
 * on from this same list, so adding a rule here changes both.
 */
export type ApprovalRuleKey =
  | "controlled"
  | "purchaseOrders"
  | "transfers"
  | "refunds"
  | "writeOffs";

export type ApprovalRule = {
  key: ApprovalRuleKey;
  label: string;
  /** Enforced by the API and cannot be switched off. */
  locked?: boolean;
  isOn: (settings: TenantSettings) => boolean;
};

export const APPROVAL_RULES: ApprovalRule[] = [
  { key: "controlled", label: "Controlled medicines", locked: true, isOn: () => true },
  {
    key: "purchaseOrders",
    label: "Purchase orders over",
    isOn: (s) => s.approvalRequiredPurchaseOrderThreshold != null,
  },
  {
    key: "transfers",
    label: "Every transfer between branches",
    isOn: (s) => s.approvalRequiredForBranchTransfers,
  },
  {
    key: "refunds",
    label: "Refunds over",
    isOn: (s) => s.approvalRequiredReturnThreshold != null,
  },
  {
    key: "writeOffs",
    label: "Write-offs over",
    isOn: (s) => s.approvalRequiredWriteOffThreshold != null,
  },
];

export function approvalRuleLabel(key: ApprovalRuleKey): string {
  return APPROVAL_RULES.find((rule) => rule.key === key)?.label ?? key;
}
