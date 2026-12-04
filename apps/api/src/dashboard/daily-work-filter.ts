import type { DailyWorkItem, WorkFilter } from "@pharmaceylon/shared";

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