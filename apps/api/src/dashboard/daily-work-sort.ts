import type { DailyWorkItem } from "@pharmaceylon/shared";

/** Same ordering as `daily-work.service.ts` (`ORDER BY` in the work query). */
export function compareDailyWorkItems(a: DailyWorkItem, b: DailyWorkItem): number {
  if (a.blocked !== b.blocked) return a.blocked ? 1 : -1;
  if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
  if (a.priority !== b.priority) return a.priority - b.priority;
  const aDecision = a.approval && !a.blocked;
  const bDecision = b.approval && !b.blocked;
  if (aDecision !== bDecision) return aDecision ? -1 : 1;
  if (a.mine !== b.mine) return a.mine ? -1 : 1;
  const aDue = a.dueAt ? Date.parse(a.dueAt) : Number.POSITIVE_INFINITY;
  const bDue = b.dueAt ? Date.parse(b.dueAt) : Number.POSITIVE_INFINITY;
  if (aDue !== bDue) return aDue - bDue;
  const aCreated = Date.parse(a.createdAt);
  const bCreated = Date.parse(b.createdAt);
  if (aCreated !== bCreated) return aCreated - bCreated;
  return a.id.localeCompare(b.id);
}

export function sortDailyWorkItems(items: DailyWorkItem[]): DailyWorkItem[] {
  return [...items].sort(compareDailyWorkItems);
}