"use client";

import { useEffect, useState } from "react";
import { withBranch } from "@/lib/api-branch";
import { useDashboardRefresh } from "./use-dashboard-refresh";
import { apiJson } from "@/lib/auth-client";

export type CustomerBreakdown = {
  total: number;
  registered: number;
  walkIn: number;
  newCustomers: number;
  repeatCustomers: number;
  activity?: {
    total: number;
    newCustomers: number;
    returningCustomers: number;
    walkIn: number;
    yesterdayToNow?: number;
    yesterdayTotal: number;
  };
};

/** Today's counter footfall split by identity (walk-in/registered) and, within
 * registered, by behavior (new/repeat) — see /analytics/customer-breakdown. */
export function useCustomerBreakdown(branchId: string | null | undefined) {
  const refreshVersion = useDashboardRefresh();
  const [failed, setFailed] = useState(false);
  const [result, setResult] = useState<{
    branchId: string;
    data: CustomerBreakdown;
  } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!branchId) {
      setResult(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setFailed(false);
    void apiJson<CustomerBreakdown>(
      withBranch("/analytics/customer-breakdown", branchId),
    )
      .then((res) => {
        if (!cancelled) setResult({ branchId, data: res });
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
        if (!cancelled) setResult(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [branchId, refreshVersion]);

  return {
    data: result?.branchId === branchId ? (result?.data ?? null) : null,
    loading,
    failed,
  };
}
