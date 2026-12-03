import type { DailyWorkItem, WorkFilter } from "@pharmaceylon/shared";

/** Mirrors the SQL filter predicate in `DailyWorkService.get`. */
export function matchesWorkFilter(item: DailyWorkItem, filter: WorkFilter): boolean {
  switch (filter) {
    case "mine":
      return item.mine;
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

export function isWorkScopeTruncated(
  loadedItems: number,
  scopeCount: number,
  fullyLoadedItems: number,
  totalInScope: number,
): boolean {
  return loadedItems < scopeCount || fullyLoadedItems < totalInScope;
}