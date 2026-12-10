import type { CounterAlertRule, CounterAlertType } from "@pharmaceylon/shared";
import type { ApprovalRoleOption } from "../lib/tenant-settings";

/** The counter alert types, grouped as the Phase 5 board shows them. Every type is in one group. */
export const ALERT_GROUPS: { title: string; types: CounterAlertType[] }[] = [
  { title: "Connection", types: ["counter_offline", "sync_failed", "permission_expiring", "snapshot_stale"] },
  { title: "People and devices", types: ["pin_switched_off", "device_lost"] },
  { title: "Cash and stock", types: ["discrepancy_opened", "incident_note"] },
  { title: "Branch", types: ["fallback_changed"] },
];

/** "tells branch managers and the owner"-style line for a rule's recipients. */
export function tellsLine(rule: CounterAlertRule, roles: ApprovalRoleOption[]): string {
  if (!rule.enabled) return "Off";
  if (rule.recipientRoleKeys.length === 0) return "Nobody receives it yet";
  const names = rule.recipientRoleKeys
    .map((key) => roles.find((r) => r.key === key)?.name ?? key)
    .sort((a, b) => a.localeCompare(b));
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `Tells ${list}`;
}

function sameRule(a: CounterAlertRule, b: CounterAlertRule): boolean {
  return (
    a.enabled === b.enabled &&
    a.thresholdMinutes === b.thresholdMinutes &&
    a.recipientRoleKeys.length === b.recipientRoleKeys.length &&
    a.recipientRoleKeys.every((k) => b.recipientRoleKeys.includes(k))
  );
}

/** Lower-case alert labels of the rules that differ, for the Save bar. */
export function alertChanges(
  saved: CounterAlertRule[],
  draft: CounterAlertRule[],
  label: (type: CounterAlertType) => string,
): string[] {
  return draft
    .filter((rule) => {
      const before = saved.find((r) => r.type === rule.type);
      return !before || !sameRule(before, rule);
    })
    .map((rule) => label(rule.type).toLowerCase());
}
