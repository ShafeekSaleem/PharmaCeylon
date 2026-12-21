import type { ComponentType } from "react";
import type { DashboardData } from "../hooks/use-dashboard-data";
import type { DashboardRole } from "../lib/dashboard-role";

/** The two owner and manager dashboard views: one branch, or every branch they run (Dec 21). */
export type DashboardView = "branch" | "branches";

export const VIEW_LABELS: Record<DashboardView, string> = {
  branch: "Current branch",
  branches: "All branches",
};

/** Grid is 12 columns wide at desktop; `md`/`sm` breakpoints scale down
 * automatically (see dashboard-canvas.tsx). A widget is either one narrow
 * column or spans two ("wide") — width is not user-controlled. */
export type WidgetWidth = "narrow" | "wide";

export const WIDGET_WIDTH_COLS: Record<WidgetWidth, number> = {
  narrow: 4,
  wide: 8,
};

/** Only position is persisted — width/height always come from the widget's
 * registry entry (`width`/`rows`), never from saved state, so a widget can't
 * be resized (drag to move is the only user-controlled layout change). */
export type WidgetInstance = { key: string; x: number; y: number };

export type WidgetDef = {
  /** Stable id, e.g. "owner.inventory-health" — referenced by saved layouts. */
  key: string;
  title: string;
  /** Which role catalogs offer this entry (Phase A: exactly one role each,
   * except widgets whose underlying component is already role-agnostic). */
  roles: DashboardRole[];
  /** Grouping label in the Add Widget drawer. */
  category: string;
  width: WidgetWidth;
  /** First-paint grid-row height (1 row = 12px + margin, see dashboard-canvas.tsx), used until
   * the card has been measured; after that the canvas sizes it from its content (UI1 #205). */
  rows: number;
  component?: ComponentType<{ data: DashboardData }>;
  /** Which views can show it (Dec 21); Current branch alone when left out. A widget for both
   * views reads one branch on Current branch and every branch on All branches. */
  views?: DashboardView[];
  /** A different width in one view, e.g. Money today is narrow on All branches. */
  widths?: Partial<Record<DashboardView, WidgetWidth>>;
};

export function widgetViews(def: WidgetDef): DashboardView[] {
  return def.views ?? ["branch"];
}
