import { DAILY_WORK_STEP_PERMISSIONS, type DailyWorkKind } from "@pharmaceylon/shared";
import { DAILY_WORK_KIND_DEFS } from "./daily-work-kinds";
import { APPROVAL_ACTIONS } from "../security/approval-documents";

/** Permission required to complete the item's current step (assignee eligibility). */
export function dailyWorkStepPermission(kind: DailyWorkKind): string {
  const direct = (DAILY_WORK_STEP_PERMISSIONS as Partial<Record<string, string>>)[kind];
  if (direct) return direct;
  const def = DAILY_WORK_KIND_DEFS[kind];
  if (def && "approvalAction" in def) {
    return APPROVAL_ACTIONS[def.approvalAction].approvalPermission;
  }
  return "tenant.management";
}