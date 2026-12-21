"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type {
  WidgetInsight,
  WidgetInsightWidget,
  WidgetInsightsResponse,
} from "@pharmaceylon/shared";
import { apiJson } from "@/lib/auth-client";
import { useDashboardRefresh } from "./use-dashboard-refresh";
import { scopedHref, type DashboardView } from "../lib/dashboard-links";

/**
 * Widget insights (Dec 20, 2026): one read per dashboard view, shared through context, so each
 * card only asks for its own notes. With no provider above it a card shows none.
 */
export const WidgetInsightsContext = createContext<WidgetInsightsResponse["widgets"] | null>(null);

/** Which dashboard view the cards sit on, so their links open reports in the same scope (Dec 21). */
export const DashboardViewContext = createContext<DashboardView | null>(null);

/** The link, with the report scope of the view it sits on. */
export function useScopedHref(): (href: string) => string {
  const view = useContext(DashboardViewContext);
  return (href) => scopedHref(href, view);
}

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
  /** The ask on its way, for this scope and branch; a refresh never cuts it off. */
  const pending = useRef<{ key: string; abort: AbortController } | null>(null);
  const key = enabled && branchId ? `${scope}:${branchId}` : null;

  // A new scope or branch drops the old notes and any ask still on its way for them.
  useEffect(() => {
    setWidgets(null);
    return () => {
      pending.current?.abort.abort();
      pending.current = null;
    };
  }, [key]);

  // Ask on arrival and on each dashboard refresh. Working the notes out can take a while, so a
  // refresh that comes while an ask is on its way waits for that one instead of starting over
  // (Dec 20: page focus and the 60-second refresh kept cutting the ask off, so no notes showed).
  useEffect(() => {
    if (!key || !branchId || pending.current?.key === key) return;
    const abort = new AbortController();
    pending.current = { key, abort };
    const done = () => {
      if (pending.current?.abort === abort) pending.current = null;
    };
    apiJson<WidgetInsightsResponse>(`/dashboard/widget-insights?scope=${scope}`, {
      signal: abort.signal,
      cache: "no-store",
      headers: { "x-branch-id": branchId },
    }).then(
      (data) => {
        done();
        if (!abort.signal.aborted) setWidgets(data.widgets);
      },
      // Insights are extra: when they can't load, the cards keep what they showed before.
      () => done(),
    );
  }, [key, scope, branchId, refresh]);
  return (
    <DashboardViewContext.Provider value={scope}>
      <WidgetInsightsContext.Provider value={widgets}>{children}</WidgetInsightsContext.Provider>
    </DashboardViewContext.Provider>
  );
}

/** The notes for one widget, most urgent first; empty while loading or with nothing to say. */
export function useWidgetInsights(widget: WidgetInsightWidget): WidgetInsight[] {
  const widgets = useContext(WidgetInsightsContext);
  return widgets?.[widget] ?? [];
}
