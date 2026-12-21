"use client";

import { useCallback, useMemo, useState, type ReactNode } from "react";
import { Responsive, WidthProvider, type Layout } from "react-grid-layout";
import "react-grid-layout/css/styles.css";
import type { DashboardData } from "../hooks/use-dashboard-data";
import {
  WIDGET_WIDTH_COLS,
  type WidgetDef,
  type WidgetInstance,
} from "../widgets/types";
import { WidgetFrame } from "./widget-frame";
import { widgetDataSources } from "../lib/widget-data-sources";
import { packDashboardLayout } from "../lib/responsive-layout";
import { evenRowHeights } from "../lib/even-rows";
import {
  CANVAS_MARGIN_Y,
  CANVAS_ROW_HEIGHT,
  rowsForHeight,
} from "../lib/content-rows";
import css from "../dashboard.module.css";

const ResponsiveGridLayout = WidthProvider(Responsive);

/** The widget area is three equal tracks of four columns (redesign, Dec 2026): a narrow card
 * takes one track and a wide card two, so a card dropped part-way across a track lands on the
 * nearest track edge that still fits it. */
export function snapToTrack(x: number, w: number, cols = 12, track = 4): number {
  const snapped = Math.round(x / track) * track;
  return Math.max(0, Math.min(snapped, cols - w));
}

const BREAKPOINTS = { lg: 1200, md: 768, sm: 0 };
const COLS = { lg: 12, md: 8, sm: 1 };
const OVERVIEW_BREAKPOINTS = { ...BREAKPOINTS, lg: 1000 };
const PRIORITIES_KEY = "branch.priorities";
const MOBILE_BREAKPOINT = "sm";

type Props = {
  catalog: WidgetDef[];
  layout: WidgetInstance[];
  /** The branch view's data; All branches draws every card itself through `bodies` (Dec 21). */
  data?: DashboardData;
  isEditing: boolean;
  /** The user's saved arrangement hasn't loaded yet — until it has, `layout`
   * only holds the role's default arrangement, which may not match what
   * this user actually saved. Render inert skeleton cards instead of real
   * widgets so there's one clean paint once the real layout is known,
   * instead of a default-then-custom flash. */
  loading?: boolean;
  onLayoutChange: (next: WidgetInstance[]) => void;
  onRemoveWidget: (key: string) => void;
  priorities?: ReactNode;
  bodies?: Readonly<Record<string, ReactNode>>;
};

/** The customizable middle section of the dashboard. Renders the same way in
 * view and edit mode — only drag interactivity toggles — so a user's saved
 * arrangement looks the same whether or not they're editing. Widget size is
 * never stored or resizable — only position is user-controlled. Width comes
 * from the registry; height is the card's measured content (UI1 #205), with
 * the registry's row count only until the first measurement, so a card never
 * scrolls inside itself or stands empty below its content, and vertical
 * compaction closes the gap a shorter neighbour used to leave. Mobile (`sm`
 * breakpoint) always renders read-only, stacked, regardless of `isEditing`. */
export function DashboardCanvas({
  catalog,
  layout,
  data,
  isEditing,
  loading,
  onLayoutChange,
  onRemoveWidget,
  priorities,
  bodies,
}: Props) {
  const [breakpoint, setBreakpoint] = useState<string>(() =>
    typeof window !== "undefined" && window.innerWidth < BREAKPOINTS.md
      ? MOBILE_BREAKPOINT
      : "lg",
  );
  const isMobile = breakpoint === MOBILE_BREAKPOINT;
  /** Only the wide layout evens heights; the narrower ones repack cards into other rows. */
  const lgEven = breakpoint === "lg";
  // Each card's natural height in px, measured by its frame.
  const [heights, setHeights] = useState<Record<string, number>>({});
  const onHeight = useCallback((key: string, px: number) => {
    setHeights((prev) =>
      Math.abs((prev[key] ?? -1) - px) < 1 ? prev : { ...prev, [key]: px },
    );
  }, []);

  const catalogByKey = useMemo(
    () => new Map(catalog.map((w) => [w.key, w])),
    [catalog],
  );
  const visibleLayout = useMemo(
    () => layout.filter((item) => catalogByKey.has(item.key)),
    [layout, catalogByKey],
  );

  const rglLayout: Layout[] = useMemo(
    () => [
      ...(priorities
        ? [
            {
              i: PRIORITIES_KEY,
              x: 0,
              y: 0,
              w: 8,
              h:
                heights[PRIORITIES_KEY] === undefined
                  ? 20
                  : rowsForHeight(heights[PRIORITIES_KEY]),
              static: true,
            },
          ]
        : []),
      ...visibleLayout.map((item) => {
        const def = catalogByKey.get(item.key)!;
        const measured = heights[item.key];
        return {
          i: item.key,
          x: item.x,
          y: item.y,
          w: WIDGET_WIDTH_COLS[def.width],
          h:
            measured !== undefined
              ? rowsForHeight(measured)
              : item.key.endsWith(".recent-transactions") &&
                  (data?.todaySales.length ?? 0) === 0
                ? 7
                : def.rows,
        };
      }),
    ],
    [priorities, visibleLayout, catalogByKey, data?.todaySales.length, heights],
  );
  // On a wide screen, cards side by side whose heights are close are given one height; each card
  // still measures its own content, so the evening never feeds back into the measurement.
  const even = useMemo(
    () =>
      isEditing
        ? { layout: rglLayout, stretched: new Set<string>() }
        : evenRowHeights(rglLayout, undefined, heights),
    [rglLayout, isEditing, heights],
  );
  const responsiveLayouts = useMemo(
    () => ({
      lg: even.layout,
      md: packDashboardLayout(rglLayout, 8),
      sm: packDashboardLayout(
        rglLayout.map((item) =>
          // Measured cards already have their stacked height; these are first-paint guesses.
          heights[item.i] !== undefined
            ? item
            : item.i.endsWith(".business-overview")
              ? { ...item, h: 28 }
              : item.i.endsWith(".cash-flow")
                ? { ...item, h: 20 }
                : item.i.endsWith(".payment-methods")
                  ? { ...item, h: 16 }
                  : item,
        ),
        1,
      ),
    }),
    [rglLayout, even.layout, heights],
  );

  function handleLayoutChange(next: Layout[]) {
    if (!isEditing) return;
    onLayoutChange(
      next
        .filter(({ i }) => i !== PRIORITIES_KEY)
        .map((item) => ({ key: item.i, x: snapToTrack(item.x, item.w), y: item.y })),
    );
  }

  if (loading) {
    return (
      <ResponsiveGridLayout
        className={css.canvas}
        layouts={responsiveLayouts}
        breakpoints={priorities ? OVERVIEW_BREAKPOINTS : BREAKPOINTS}
        cols={COLS}
        rowHeight={CANVAS_ROW_HEIGHT}
        margin={[14, CANVAS_MARGIN_Y]}
        containerPadding={[0, 0]}
        compactType="vertical"
        isDraggable={false}
        isResizable={false}
        useCSSTransforms
        onBreakpointChange={(next) => setBreakpoint(next)}
      >
        {priorities ? (
          <div key={PRIORITIES_KEY} data-widget-key={PRIORITIES_KEY}>
            <WidgetFrame
              widgetKey={PRIORITIES_KEY}
              title="Today’s priorities"
              isEditing={false}
              onRemove={onRemoveWidget}
              onHeight={onHeight}
            >
              {priorities}
            </WidgetFrame>
          </div>
        ) : null}
        {visibleLayout.map((item) => (
          <div key={item.key} data-widget-key={item.key}>
            <div className={css.widgetSkeleton} aria-hidden />
          </div>
        ))}
      </ResponsiveGridLayout>
    );
  }

  return (
    <ResponsiveGridLayout
      className={css.canvas}
      layouts={responsiveLayouts}
      breakpoints={priorities ? OVERVIEW_BREAKPOINTS : BREAKPOINTS}
      cols={COLS}
      rowHeight={CANVAS_ROW_HEIGHT}
      margin={[14, CANVAS_MARGIN_Y]}
      containerPadding={[0, 0]}
      compactType="vertical"
      isDraggable={isEditing && !isMobile}
      isResizable={false}
      draggableHandle=".rgl-drag-handle"
      useCSSTransforms
      onBreakpointChange={(next) => setBreakpoint(next)}
      onLayoutChange={priorities ? undefined : handleLayoutChange}
      onDragStop={priorities ? handleLayoutChange : undefined}
    >
      {priorities ? (
        <div key={PRIORITIES_KEY} data-widget-key={PRIORITIES_KEY} data-measured={Math.round(heights[PRIORITIES_KEY] ?? -1)} data-breakpoint={breakpoint}>
          <WidgetFrame
            widgetKey={PRIORITIES_KEY}
            title="Today’s priorities"
            isEditing={false}
            onRemove={onRemoveWidget}
            onHeight={onHeight}
            stretch={lgEven && even.stretched.has(PRIORITIES_KEY)}
          >
            {priorities}
          </WidgetFrame>
        </div>
      ) : null}
      {visibleLayout.map((item) => {
        const def = catalogByKey.get(item.key)!;
        const Body = def.component;
        const unavailable = data
          ? widgetDataSources(item.key).filter((source) => data.failedSections.has(source))
          : [];
        return (
          <div key={item.key} data-widget-key={item.key} data-measured={Math.round(heights[item.key] ?? -1)}>
            <WidgetFrame
              widgetKey={item.key}
              title={def.title}
              isEditing={isEditing && !isMobile}
              width={def.width}
              onRemove={onRemoveWidget}
              onHeight={onHeight}
              stretch={lgEven && even.stretched.has(item.key)}
            >
              {unavailable.length > 0 ? (
                <div className={css.widgetErrorState} role="status">
                  <strong>{def.title} is unavailable</strong>
                  <p>
                    Couldn’t load {unavailable.join(", ").toLowerCase()}.
                    Refresh to try again.
                  </p>
                  <button type="button" onClick={() => void data?.reload()}>
                    Retry
                  </button>
                </div>
              ) : bodies && item.key in bodies ? (
                bodies[item.key]
              ) : Body && data ? (
                <Body data={data} />
              ) : null}
            </WidgetFrame>
          </div>
        );
      })}
    </ResponsiveGridLayout>
  );
}
