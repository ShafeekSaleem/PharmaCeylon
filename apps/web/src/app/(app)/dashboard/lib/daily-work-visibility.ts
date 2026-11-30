import {
  SALES_RECOVERY_DAILY_WORK_KINDS,
  type DailyWorkItem,
  type DailyWorkKind,
  type DailyWorkResponse,
  type WorkFilter,
} from "@pharmaceylon/shared";

export function isSalesRecoveryDailyWorkKind(
  kind: DailyWorkKind | string,
): boolean {
  return (SALES_RECOVERY_DAILY_WORK_KINDS as readonly string[]).includes(kind);
}

function filterKeysForItem(item: DailyWorkItem): WorkFilter[] {
  const keys: WorkFilter[] = ["all"];
  if (item.mine) keys.push("mine");
  if (item.approval) keys.push("approvals");
  if (item.overdue) keys.push("overdue");
  if (item.where === "counter") keys.push("counter");
  return keys;
}

/** Mirrors Sales recovery tabs: managers only (`tenant.management`). */
export function visibleDailyWorkResponse(
  data: DailyWorkResponse,
  mayManageTenant: boolean,
  permissionsReady = true,
): DailyWorkResponse {
  if (!permissionsReady) return data;
  if (mayManageTenant) return data;
  const removed = data.items.filter((item) =>
    isSalesRecoveryDailyWorkKind(item.kind),
  );
  if (removed.length === 0) return data;
  const items = data.items.filter(
    (item) => !isSalesRecoveryDailyWorkKind(item.kind),
  );
  const counts = { ...data.counts };
  const categories = { ...data.categories };
  for (const item of removed) {
    for (const key of filterKeysForItem(item)) {
      counts[key] = Math.max(0, (counts[key] ?? 0) - 1);
    }
    const cat = categories[item.category] ?? 0;
    if (cat > 0) categories[item.category] = cat - 1;
  }
  return {
    ...data,
    items,
    total: Math.max(0, data.total - removed.length),
    counts,
    categories,
  };
}