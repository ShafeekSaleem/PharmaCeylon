"use client";

import { useEffect, useState } from "react";
import type {
  CounterJournalSyncStatus,
  TerminalCounterView,
} from "@pharmaceylon/shared";
import { usePermissions } from "@/lib/permissions";
import { countersApi } from "../../settings/counters/counters-api";
import type { DashboardData } from "./use-dashboard-data";

export type CounterStatusLoad = {
  counters: TerminalCounterView[] | null;
  journals: CounterJournalSyncStatus | null;
  failed: boolean;
};

/** Reads the selected branch’s counter and sync status. Pass enabled false to skip the request,
 * as the Current branch view does while its Counters signal is hidden. */
export function useCounterStatus(data: DashboardData, enabled = true) {
  const { permissionKeys, accessResolved } = usePermissions();
  const canManage = permissionKeys.includes("tenant.management");
  const [loaded, setLoaded] = useState<CounterStatusLoad | null>(null);

  useEffect(() => {
    if (!accessResolved || !canManage || !enabled) return;
    let cancelled = false;
    const quiet = <T,>(request: Promise<T>) => request.catch(() => null);
    void Promise.all([
      quiet(countersApi.counters()),
      quiet(countersApi.journalStatus()),
    ]).then(([counters, journals]) => {
      if (!cancelled)
        setLoaded({
          counters: counters?.filter(({ isActive }) => isActive) ?? null,
          journals,
          failed: counters === null,
        });
    });
    return () => {
      cancelled = true;
    };
  }, [accessResolved, canManage, enabled, data.branchId, data.lastUpdatedAt]);

  return enabled ? loaded : null;
}
