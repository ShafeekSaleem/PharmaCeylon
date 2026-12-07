import {
  dailyWorkTaskStage,
  dailyWorkUrgency,
  type DailyWorkItem,
  type DailyWorkTaskStage,
  type DailyWorkUrgency,
  type WorkCategory,
  type WorkFilter,
} from "@pharmaceylon/shared";

/** W11 #145: the overview's Module / Stage / Urgency filters (`scope=branches`). */
export type OverviewFilters = {
  modules?: readonly WorkCategory[];
  stages?: readonly DailyWorkTaskStage[];
  urgencies?: readonly DailyWorkUrgency[];
};

export function overviewFiltersActive(filters: OverviewFilters): boolean {
  return Boolean(filters.modules?.length || filters.stages?.length || filters.urgencies?.length);
}

/**
 * Same rule as the web's filter panel (shared stage and urgency helpers). Urgency's "today" is
 * the row's own branch time zone.
 */
export function matchesOverviewFilters(
  item: DailyWorkItem,
  filters: OverviewFilters,
  asOf: string,
  timezone: string,
): boolean {
  if (filters.modules?.length && !filters.modules.includes(item.category)) return false;
  if (filters.stages?.length && !filters.stages.includes(dailyWorkTaskStage(item))) return false;
  if (
    filters.urgencies?.length &&
    !filters.urgencies.includes(dailyWorkUrgency(item, asOf, timezone))
  ) {
    return false;
  }
  return true;
}

/** Mirrors the SQL filter predicate in `DailyWorkService.get`. */
export function matchesWorkFilter(item: DailyWorkItem, filter: WorkFilter): boolean {
  switch (filter) {
    case "mine":
      return item.mine;
    case "team":
      return item.team;
    case "approvals":
      return item.approval && !item.blocked;
    case "overdue":
      return item.overdue;
    case "counter":
      return item.where === "counter";
    case "blocked":
      return item.blocked;
    default:
      return true;
  }
}

export function earliestDueAt(items: ReadonlyArray<{ dueAt: string | null }>): string | null {
  let best: string | null = null;
  let bestMs = Number.POSITIVE_INFINITY;
  for (const item of items) {
    if (!item.dueAt) continue;
    const ms = Date.parse(item.dueAt);
    if (ms < bestMs) {
      bestMs = ms;
      best = item.dueAt;
    }
  }
  return best;
}

export function isWorkScopeTruncated(
  loadedItems: number,
  scopeCount: number,
  fullyLoadedItems: number,
  totalInScope: number,
): boolean {
  return loadedItems < scopeCount || fullyLoadedItems < totalInScope;
}