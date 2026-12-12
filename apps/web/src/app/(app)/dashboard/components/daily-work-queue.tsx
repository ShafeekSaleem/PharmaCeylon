"use client";

import type { DailyWorkItem } from "@pharmaceylon/shared";
import { DISPLAY_LOCALE } from "@pharmaceylon/shared";
import type { DashboardRole } from "../lib/dashboard-role";
import { DailyWorkWorkspace } from "./daily-work-workspace";

export function workTiming(
  item: DailyWorkItem,
  timezone: string,
  asOf: string,
): string {
  if (!item.dueAt) {
    const minutes = Math.max(
      0,
      Math.floor(
        (new Date(asOf).getTime() - new Date(item.createdAt).getTime()) /
          60_000,
      ),
    );
    if (item.category === "counter")
      return minutes < 1
        ? "Just held"
        : minutes < 60
          ? `${minutes} min waiting`
          : `${Math.floor(minutes / 60)}h ${minutes % 60}m waiting`;
    return `Opened ${new Date(item.createdAt).toLocaleDateString(DISPLAY_LOCALE, { day: "numeric", month: "short", timeZone: timezone })}`;
  }
  return `${item.overdue ? "Overdue · " : "Due "}${new Date(item.dueAt).toLocaleString(DISPLAY_LOCALE, { day: "numeric", month: "short", ...(item.category === "stocktakes" ? ({ hour: "2-digit", minute: "2-digit" } as const) : {}), timeZone: timezone })}`;
}

export function DailyWorkQueue({
  role,
  branchId,
  refreshKey,
  overview = false,
  initialFilter,
  onOverviewChange,
  embedded = false,
}: {
  role: DashboardRole;
  branchId: string | null;
  refreshKey: string | null;
  overview?: boolean;
  initialFilter?: "overdue" | "approvals";
  onOverviewChange?: (next: boolean) => void;
  /** Renders inside the v6 grid queue slot (My branches overview). */
  embedded?: boolean;
}) {
  return (
    <DailyWorkWorkspace
      role={role}
      branchId={branchId}
      refreshKey={refreshKey}
      overview={overview}
      initialFilter={initialFilter}
      onOverviewChange={onOverviewChange}
      embedded={embedded}
    />
  );
}