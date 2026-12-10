"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  DailyWorkResponse,
  DailyWorkTaskStage,
  DailyWorkUrgency,
  WorkCategory,
  WorkFilter,
} from "@pharmaceylon/shared";
import { apiJson } from "@/lib/auth-client";
import { WORK_PAGE_SIZE } from "../lib/fixed-layout";

export type UseDailyWorkOptions = {
  scope?: "branches";
  deadline?: "due";
  branchIds?: string[];
  /** Load one large server page (for client-side filter + paging). */
  loadFullPage?: boolean;
  /** W11 #145: overview filters, sent to the server with `scope=branches`. */
  modules?: readonly WorkCategory[];
  stages?: readonly DailyWorkTaskStage[];
  urgencies?: readonly DailyWorkUrgency[];
};

export function useDailyWork(
  branchId: string | null,
  refreshKey: string | null,
  initialFilter: WorkFilter = "all",
  pageSize = WORK_PAGE_SIZE,
  options?: UseDailyWorkOptions,
) {
  const [filter, setFilter] = useState<WorkFilter>(initialFilter);
  const [category, setCategory] = useState<WorkCategory | "">("");
  /** W11 #145: list only the tasks I snoozed (they are left out of everything otherwise). */
  const [snoozedOnly, setSnoozedOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<DailyWorkResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const sequence = useRef(0);
  const reload = useCallback(() => setRetry((n) => n + 1), []);

  useEffect(() => {
    let lastRefresh = Date.now();
    const refresh = () => {
      if (
        document.visibilityState !== "visible" ||
        Date.now() - lastRefresh < 5_000
      )
        return;
      lastRefresh = Date.now();
      reload();
    };
    const interval = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [reload]);

  useEffect(() => {
    const controller = new AbortController();
    const id = ++sequence.current;
    const active = () => id === sequence.current && !controller.signal.aborted;
    if (!branchId) {
      setData(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const requestPage = options?.loadFullPage ? 1 : page;
    const requestSize = options?.loadFullPage
      ? Math.max(pageSize, 100)
      : pageSize;
    const params = new URLSearchParams({
      filter,
      page: String(requestPage),
      pageSize: String(requestSize),
    });
    if (category) params.set("category", category);
    if (options?.deadline) params.set("deadline", options.deadline);
    if (snoozedOnly && options?.scope !== "branches")
      params.set("snoozed", "only");
    if (options?.scope === "branches") {
      params.set("scope", "branches");
      if (options.branchIds?.length) {
        params.set("branchIds", options.branchIds.join(","));
      }
      if (options.modules?.length)
        params.set("modules", options.modules.join(","));
      if (options.stages?.length)
        params.set("stages", options.stages.join(","));
      if (options.urgencies?.length)
        params.set("urgencies", options.urgencies.join(","));
    }
    void apiJson<DailyWorkResponse>(`/dashboard/work?${params}`, {
      signal: controller.signal,
      headers: { "x-branch-id": branchId },
    })
      .then((result) => {
        if (!active()) return;
        // Completing the final task on a page must not leave the user on an empty page.
        const lastPage = Math.max(1, Math.ceil(result.total / result.pageSize));
        if (page > lastPage) {
          setPage(lastPage);
          return;
        }
        setData(result);
      })
      .catch((err: unknown) => {
        if (active())
          setError(
            err instanceof Error
              ? err.message
              : "Couldn't load your work queue.",
          );
      })
      .finally(() => {
        if (active()) setLoading(false);
      });
    return () => controller.abort();
  }, [
    branchId,
    filter,
    category,
    snoozedOnly,
    page,
    pageSize,
    retry,
    refreshKey,
    options?.scope,
    options?.deadline,
    options?.branchIds?.join(","),
    options?.loadFullPage,
    options?.modules?.join(","),
    options?.stages?.join(","),
    options?.urgencies?.join(","),
  ]);

  return {
    data,
    loading,
    error,
    page,
    filter,
    category,
    snoozedOnly,
    reload,
    setPage,
    showSnoozed: (value: boolean) => {
      setSnoozedOnly(value);
      setPage(1);
      setData(null);
    },
    selectFilter: (value: WorkFilter) => {
      setFilter(value);
      setPage(1);
      setData(null);
    },
    selectCategory: (value: WorkCategory | "") => {
      setCategory(value);
      setPage(1);
      setData(null);
    },
  };
}
