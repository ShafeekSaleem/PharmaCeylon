"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type {
  WidgetInsight,
  WidgetInsightWidget,
  WidgetInsightsResponse,
} from "@pharmaceylon/shared";
import { apiJson } from "@/lib/auth-client";
import { useDashboardRefresh } from "./use-dashboard-refresh";

/**
 * Widget insights (Dec 20, 2026): one read per dashboard view, shared through context, so each
 * card only asks for its own notes. With no provider above it a card shows none.
 */
export const WidgetInsightsContext = createContext<WidgetInsightsResponse["widgets"] | null>(null);

export function WidgetInsightsProvider({
  scope,
  branchId,
  enabled = true,
  children,
}: {
  /** Current branch reads one branch; All branches / My branches reads every branch the person runs. */
  scope: "branch" | "branches";
  /** The top-bar branch the request goes through. */
  branchId: string | null;
  enabled?: boolean;
  children: ReactNode;
}) {
  const refresh = useDashboardRefresh();
  const [widgets, setWidgets] = useState<WidgetInsightsResponse["widgets"] | null>(null);
  useEffect(() => {
    if (!enabled || !branchId) {
      setWidgets(null);
      return;
    }
    const abort = new AbortController();
    apiJson<WidgetInsightsResponse>(`/dashboard/widget-insights?scope=${scope}`, {
      signal: abort.signal,
      cache: "no-store",
      headers: { "x-branch-id": branchId },
    }).then(
      (data) => {
        if (!abort.signal.aborted) setWidgets(data.widgets);
      },
      // Insights are extra: when they can't load, the cards show their figures without them.
      () => {
        if (!abort.signal.aborted) setWidgets(null);
      },
    );
    return () => abort.abort();
  }, [scope, branchId, enabled, refresh]);
  return <WidgetInsightsContext.Provider value={widgets}>{children}</WidgetInsightsContext.Provider>;
}

/** The notes for one widget, most urgent first; empty while loading or with nothing to say. */
export function useWidgetInsights(widget: WidgetInsightWidget): WidgetInsight[] {
  const widgets = useContext(WidgetInsightsContext);
  return widgets?.[widget] ?? [];
}
