import {
  dailyWorkUrgency,
  type DailyWorkItem,
  type DailyWorkUrgency,
  type WorkCategory,
} from "@pharmaceylon/shared";
import { priorityReason, taskStage, type TaskStage } from "./daily-work-derivations";
import type { PriorityReasonTone } from "./daily-work-derivations";

export type { DailyWorkUrgency };

export type DailyWorkClientFilters = {
  modules: WorkCategory[];
  branchIds: string[];
  stages: TaskStage[];
  urgencies: DailyWorkUrgency[];
};

export const EMPTY_CLIENT_FILTERS: DailyWorkClientFilters = {
  modules: [],
  branchIds: [],
  stages: [],
  urgencies: [],
};

export function clientFiltersActive(filters: DailyWorkClientFilters): boolean {
  return (
    filters.modules.length > 0 ||
    filters.branchIds.length > 0 ||
    filters.stages.length > 0 ||
    filters.urgencies.length > 0
  );
}

function urgencyForItem(
  item: DailyWorkItem,
  asOf: string,
  timezone: string,
): DailyWorkUrgency {
  return dailyWorkUrgency(item, asOf, timezone);
}

/** Slice a filtered list for client-side paging. */
export function pageClientFilteredItems(
  items: DailyWorkItem[],
  page: number,
  pageSize: number,
): DailyWorkItem[] {
  const start = Math.max(0, (page - 1) * pageSize);
  return items.slice(start, start + pageSize);
}

export function applyClientFilters(
  items: DailyWorkItem[],
  filters: DailyWorkClientFilters,
  asOf: string,
  timezone: string,
): DailyWorkItem[] {
  if (!clientFiltersActive(filters)) return items;
  return items.filter((item) => {
    if (filters.modules.length && !filters.modules.includes(item.category)) {
      return false;
    }
    if (
      filters.branchIds.length &&
      item.branchId &&
      !filters.branchIds.includes(item.branchId)
    ) {
      return false;
    }
    if (filters.stages.length && !filters.stages.includes(taskStage(item))) {
      return false;
    }
    if (filters.urgencies.length) {
      const u = urgencyForItem(item, asOf, timezone);
      if (!filters.urgencies.includes(u)) return false;
    }
    return true;
  });
}

export const URGENCY_LABELS: Record<DailyWorkUrgency, string> = {
  overdue: "Overdue",
  due_today: "Due today",
  urgent: "Urgent priority",
  later: "Later or no deadline",
};

export const STAGE_LABELS: Record<TaskStage, string> = {
  blocked: "Blocked",
  recovery: "Recovery",
  needs_preparation: "Needs preparation",
  pending_decision: "Pending decision",
  ready: "Ready to do",
};

export function pillToneClass(
  tone: PriorityReasonTone,
  css: Record<string, string>,
): string {
  switch (tone) {
    case "danger":
      return css.pillDanger;
    case "warn":
      return css.pillWarn;
    case "info":
      return css.pillInfo;
    case "accent":
      return css.pillAccent;
    default:
      return css.pillNeutral;
  }
}