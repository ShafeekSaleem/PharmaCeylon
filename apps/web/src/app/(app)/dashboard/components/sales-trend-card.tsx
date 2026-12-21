"use client";

import { useEffect, useId, useState, type CSSProperties } from "react";
import { DISPLAY_LOCALE, formatDayMonth } from "@pharmaceylon/shared";
import { IconBarChart } from "@/components/icons";
import { apiJson } from "@/lib/auth-client";
import { withBranch } from "@/lib/api-branch";
import { formatMoney } from "@/app/(app)/inventory/utils";
import { useDashboardRefresh } from "../hooks/use-dashboard-refresh";
import { dashboardHref } from "../lib/pos-links";
import { formatCompactAxis } from "./simple-charts";
import { DashboardWidgetLink } from "./dashboard-panel";
import { SelectField } from "@/components/ui/select-field";
import board from "./management.module.css";
import css from "./sales-trend-card.module.css";
import { InsightStrip } from "./insight-strip";
import { WidgetTitleIcon } from "./widget-title-icon";

export type TrendDays = 7 | 14 | 30;
export type DailySales = {
  date?: string;
  label: string;
  value: number;
  previousValue?: number;
  visits?: number;
  completed?: number;
};

const RANGES: TrendDays[] = [7, 14, 30];

/** "Wed 11", or "11 Nov" over longer ranges; the last bar is "Today". */
export function dayBarLabel(
  point: DailySales,
  isLast: boolean,
  days: TrendDays,
): string {
  if (isLast) return "Today";
  if (!point.date) return point.label;
  const d = new Date(`${point.date}T12:00:00`);
  if (days === 7)
    return `${d.toLocaleDateString(DISPLAY_LOCALE, { weekday: "short" })} ${d.getDate()}`;
  return formatDayMonth(d);
}

/**
 * When the last days in the range are zero, say since when, so a run of empty days reads as a
 * question about the counters rather than a flat line. Today (the last bar) is not over, so it
 * never counts towards the run on its own: it takes two whole days without sales, and none so far
 * today, before the card asks. One closed day (a Sunday) is not a question.
 */
export function quietSince(
  points: readonly DailySales[],
  days: TrendDays,
): string | null {
  const today = points.length - 1;
  if (today < 0 || points[today].value !== 0) return null;
  let i = today - 1;
  while (i >= 0 && points[i].value === 0) i--;
  const quietWholeDays = today - 1 - i;
  if (quietWholeDays < 2) return null;
  if (i < 0) return `No sales recorded in the last ${days} days.`;
  const last = points[i];
  const when = last.date
    ? new Date(`${last.date}T12:00:00`).toLocaleDateString(DISPLAY_LOCALE, {
        weekday: "long",
        day: "numeric",
        month: "short",
      })
    : last.label;
  return `No sales recorded since ${when}. Check that the counters are sending their sales.`;
}

/**
 * Sales, one bar per day (UI1 #205). Bars, not a smoothed line, so a day without sales is a zero
 * and never a dip below it. Same source as before (`/analytics/sales-pulse?days=`), scoped to the
 * top-bar branch.
 */
export function SalesTrendCard({
  analyticsBranchId,
  fallback,
  overview = false,
  onOverviewSeries,
  compact = false,
  branches,
  branchReport,
  refresh = 0,
  extraHeight = 0,
}: {
  analyticsBranchId: string | null;
  branchReport?: boolean;
  overview?: boolean;
  onOverviewSeries?: (points: DailySales[]) => void;
  compact?: boolean;
  /** The page's own 7-day trend, shown until (or if) the range read lands. */
  fallback: DailySales[];
  branches?: ReadonlyArray<{ id: string; name: string }>;
  refresh?: number;
  /** Extra chart height that fills the empty space below the dashboard on a tall screen (Dec 20). */
  extraHeight?: number;
}) {
  const titleId = useId();
  const refreshVersion = useDashboardRefresh();
  const [chartMode, setChartMode] = useState<"bar" | "line">("bar");
  const [days, setDays] = useState<TrendDays>(7);
  const [selectedBranch, setSelectedBranch] = useState("");
  const selection = branches?.some(({ id }) => id === selectedBranch)
    ? selectedBranch
    : "";
  const branchIds = branches
    ?.map(({ id }) => id)
    .sort()
    .join(",");
  const requestKey = JSON.stringify([
    days,
    branchIds,
    selection,
    analyticsBranchId,
  ]);
  const [result, setResult] = useState<{
    key: string;
    points: DailySales[] | null;
  } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      const ids =
        branchIds === undefined
          ? [analyticsBranchId]
          : selection
            ? [selection]
            : branchIds.split(",").filter(Boolean);
      const pointsByDay = new Map<string, DailySales>();
      for (let offset = 0; offset < ids.length; offset += 4) {
        if (signal.aborted) return [];
        const responses = await Promise.all(
          ids.slice(offset, offset + 4).map((id) =>
            apiJson<{
              salesTrend?: DailySales[];
              salesTrend7d?: DailySales[];
              previousSalesTrend?: Array<{ value: number }>;
            }>(
              withBranch(
                `/analytics/sales-pulse?days=${days}&compare=previous`,
                id,
              ),
              {
                signal,
                ...(id ? { headers: { "x-branch-id": id } } : {}),
              },
            ),
          ),
        );
        for (const response of responses) {
          const points = (
            response.salesTrend ??
            response.salesTrend7d ??
            []
          ).map((point, index) => ({
            ...point,
            previousValue: response.previousSalesTrend?.[index]?.value,
          }));
          if (branchIds === undefined) return points;
          if (!points.length || points.some((point) => !point.date)) {
            throw new Error("Branch sales series unavailable");
          }
          for (const point of points) {
            const date = point.date!;
            const aggregate = pointsByDay.get(date);
            pointsByDay.set(date, {
              ...point,
              visits: (aggregate?.visits ?? 0) + (point.visits ?? 0),
              completed: (aggregate?.completed ?? 0) + (point.completed ?? 0),
              value: (aggregate?.value ?? 0) + point.value,
              previousValue:
                point.previousValue !== undefined &&
                (!aggregate || aggregate.previousValue !== undefined)
                  ? (aggregate?.previousValue ?? 0) + point.previousValue
                  : undefined,
            });
          }
        }
      }
      return [...pointsByDay.values()].sort((a, b) =>
        a.date!.localeCompare(b.date!),
      );
    }
    void load().then(
      (points) => {
        if (!signal.aborted) setResult({ key: requestKey, points });
      },
      () => {
        if (!signal.aborted) setResult({ key: requestKey, points: null });
      },
    );
    return () => controller.abort();
  }, [
    days,
    branchIds,
    selection,
    analyticsBranchId,
    requestKey,
    refreshVersion,
    refresh,
  ]);

  const current = result?.key === requestKey ? result : null;
  useEffect(() => {
    if (!selection && current)
      onOverviewSeries?.(current.points?.slice(-7) ?? []);
  }, [current, selection, onOverviewSeries]);
  const failed = current?.points === null;
  const shown = current?.points ?? (days === 7 ? fallback : []);
  const hasComparison =
    shown.length > 0 &&
    shown.every((point) => point.previousValue !== undefined);
  const max = Math.max(
    0,
    ...shown.map((point) =>
      Math.max(point.value, hasComparison ? point.previousValue! : 0),
    ),
  );
  const magnitude = 10 ** Math.floor(Math.log10(max || 1));
  const ceiling =
    ([2, 4, 6, 8, 10].find((step) => step * magnitude >= max) ?? 10) *
    magnitude;
  const floor = Math.min(
    0,
    ...shown.map((point) =>
      Math.min(point.value, hasComparison ? point.previousValue! : 0),
    ),
  );
  const scale = (value: number) => ((value - floor) / (ceiling - floor)) * 100;
  const zero = scale(0);
  const quiet = branches ? null : quietSince(shown, days);
  const showValues = days === 7;
  const labelEvery = days === 30 ? 5 : days === 14 ? 2 : 1;
  const linePoints = (key: "value" | "previousValue") =>
    shown
      .map(
        (point, index) =>
          `${((index + 0.5) / shown.length) * 1000},${100 - scale(point[key] ?? 0)}`,
      )
      .slice(0, key === "previousValue" ? -1 : undefined)
      .join(" ");
  const reportHref = branches
    ? branchReport && !selection ? `/reports?category=sales&report=branch-sales&days=${days}` : null
    : dashboardHref(
        `/reports?category=sales&report=sales-summary&scope=branch&days=${days}`,
      );

  if (overview) {
    const x = (i: number) => 62 + (502 * i) / Math.max(1, shown.length - 1);
    const y = (v: number) => 130 - scale(v) * 1.08;
    const curve = (previous: boolean) =>
      shown
        .map((d, i) => {
          const val = (p: DailySales) =>
            y(previous ? p.previousValue! : p.value);
          const mid = (x(i - 1) + x(i)) / 2;
          return i
            ? `C${mid},${val(shown[i - 1])} ${mid},${val(d)} ${x(i)},${val(d)}`
            : `M${x(i)},${val(d)}`;
        })
        .join(" ");
    const path = curve(false);
    return (
      <>
        <header>
          <i>
            <IconBarChart size={18} />
          </i>
          <h2>Sales trend</h2>
          {branches && (
            <select
              aria-label="Trend branch"
              value={selection}
              onChange={(e) => setSelectedBranch(e.target.value)}
            >
              <option value="">All branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          )}
          <select
            aria-label="Trend range"
            value={days}
            onChange={(e) => setDays(Number(e.target.value) as TrendDays)}
          >
            {RANGES.map((n) => (
              <option key={n} value={n}>
                Last {n} days
              </option>
            ))}
          </select>
        </header>
        {!shown.length ? (
          <p>
            {failed
              ? "Sales trend unavailable"
              : current
                ? "No recorded sales"
                : "Loading sales…"}
          </p>
        ) : (
          <svg
            className={board.chart}
            viewBox="0 0 600 156"
            role="img"
            aria-label={shown
              .map((p) => p.label + " " + formatMoney(p.value))
              .join(", ")}
          >
            <defs>
              <linearGradient id={titleId} x2="0" y2="1">
                <stop stopColor="currentColor" stopOpacity=".25" />
                <stop offset="1" stopColor="currentColor" stopOpacity="0" />
              </linearGradient>
            </defs>
            {[0, 1, 2, 3, 4].map((i) => (
              <g key={i}>
                <path d={`M44,${130 - 27 * i}H570`} stroke="var(--pc-border)" />
                <text x="37" textAnchor="end" y={133 - 27 * i}>
                  {formatCompactAxis(floor + ((ceiling - floor) * i) / 4)}
                </text>
              </g>
            ))}
            <path d={path + " L564,130 L62,130Z"} fill={`url(#${titleId})`} />
            {hasComparison && (
              <path
                d={curve(true)}
                fill="none"
                stroke="var(--pc-muted-fg)"
                strokeDasharray="4 4"
              />
            )}
            <path
              d={path}
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
            />
            {shown.map((p, i) => (
              <g key={i} textAnchor="middle">
                <title>
                  {p.label} · {formatMoney(p.value)}
                </title>
                <circle
                  cx={x(i)}
                  cy={y(p.value)}
                  r="3.5"
                  fill="currentColor"
                  stroke="var(--pc-card-bg)"
                />
                {showValues && (
                  <text x={x(i)} y={y(p.value) - 9} fontWeight="bold">
                    {formatCompactAxis(p.value)}
                  </text>
                )}
                {(i === shown.length - 1 ||
                  (i % labelEvery === 0 &&
                    i <= shown.length - 1 - labelEvery)) && (
                  <text x={x(i)} y="150">
                    {dayBarLabel(p, i === shown.length - 1, days)}
                  </text>
                )}
              </g>
            ))}
          </svg>
        )}
        <p>
          ━ Net sales {hasComparison && ` · ┄ Previous ${days} days`} · Today so
          far
        </p>
      </>
    );
  }
  return (
    <section
      className={`${css.card} ${compact ? css.compact : ""} ${branches ? "" : css.oneBranch}`}
      aria-labelledby={titleId}
      style={extraHeight ? ({ "--plot-extra": `${extraHeight}px` } as CSSProperties) : undefined}
    >
      <div className={css.head}>
        <div className={css.titleBlock}>
          <h2 id={titleId}>
            <WidgetTitleIcon title="Sales trend" spaced />
            Sales, last {days} days
          </h2>
        </div>
        {/* Dec 21: the report link sits top right like every other widget; the chart type,
            range and branch pickers take the line the subtitle used to. */}
        {reportHref && shown.length > 0 ? (
          <span className={css.reportLink}>
            <DashboardWidgetLink href={reportHref}>Sales report</DashboardWidgetLink>
          </span>
        ) : null}
        <div className={css.trendControls}>
          <div
            className={css.modeToggle}
            role="group"
            aria-label="Sales trend chart type"
          >
            <button
              type="button"
              aria-label="Bar chart"
              title="Bar chart"
              aria-pressed={chartMode === "bar"}
              onClick={() => setChartMode("bar")}
            >
              <IconBarChart size={15} />
            </button>
            <button
              type="button"
              aria-label="Line chart"
              title="Line chart"
              aria-pressed={chartMode === "line"}
              onClick={() => setChartMode("line")}
            >
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  d="m4 18 6-7 4 3 6-8"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          </div>
          <SelectField
            compact
            hideLabel
            fullWidth={false}
            className={css.rangeSelect}
            label="Sales trend range"
            value={String(days)}
            onChange={(value) => {
              const next = Number(value) as TrendDays;
              if (next !== days) setDays(next);
            }}
            options={RANGES.map((n) => ({
              value: String(n),
              label: `Last ${n} days`,
              shortLabel: `${n} days`,
            }))}
          />
          {branches && branches.length > 1 ? (
            <SelectField
              compact
              hideLabel
              fullWidth={false}
              className={css.branchSelect}
              label="Sales trend branch"
              value={selection}
              onChange={setSelectedBranch}
              options={[
                { value: "", label: "All branches" },
                ...branches.map(({ id, name }) => ({ value: id, label: name })),
              ]}
            />
          ) : null}
        </div>
        {!branches && quiet ? <p className={css.subtitle}>{quiet}</p> : null}
      </div>
      {branches?.length === 0 ? (
        <p className={css.empty}>No branches to show.</p>
      ) : failed && shown.length === 0 ? (
        <p className={css.empty} role="status">
          Sales trend unavailable. Refresh to try again.
        </p>
      ) : shown.length === 0 ? (
        <p className={css.empty}>Loading sales…</p>
      ) : (
        <>
          <div className={css.chart}>
            <span className={css.currency}>LKR</span>
            <div className={css.axis} aria-hidden="true">
              <span>{formatCompactAxis(ceiling)}</span>
              <span>{formatCompactAxis((ceiling + floor) / 2)}</span>
              <span>{formatCompactAxis(floor)}</span>
            </div>
            <div className={css.gridlines} aria-hidden="true" />
            {chartMode === "line" || hasComparison ? (
              <svg
                className={css.series}
                viewBox="0 0 1000 100"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                {hasComparison ? (
                  <polyline
                    className={css.previousLine}
                    points={linePoints("previousValue")}
                  />
                ) : null}
                {chartMode === "line" ? (
                  <polyline
                    className={css.currentLine}
                    points={linePoints("value")}
                  />
                ) : null}
              </svg>
            ) : null}
            <ol
              className={css.bars}
              style={{
                gridTemplateColumns: `repeat(${shown.length}, minmax(0, 1fr))`,
              }}
            >
              {shown.map((p, i) => {
                const last = i === shown.length - 1;
                const label = dayBarLabel(
                  p,
                  last &&
                    (!branches || Boolean(selection) || branches.length === 1),
                  days,
                );
                const pct = scale(p.value);
                const showLabel =
                  last || (shown.length - 1 - i) % labelEvery === 0;
                return (
                  <li
                    key={p.date ?? `${p.label}-${i}`}
                    className={css.day}
                    tabIndex={0}
                    aria-label={`${label}: ${formatMoney(p.value)}${hasComparison && !last ? `, previous period: ${formatMoney(p.previousValue!)}` : ""}`}
                  >
                    <span className={css.plot}>
                      <span
                        className={css.tooltip}
                        aria-hidden
                        data-side={i < shown.length / 3 ? "start" : i >= (shown.length * 2) / 3 ? "end" : "middle"}
                        style={{ bottom: `calc(${Math.max(pct, zero)}% + ${showValues ? "1.45rem" : "0.6rem"})` }}
                      >
                        <b>{label} · {formatMoney(p.value)}</b>
                        {hasComparison && !last && <span>Previous · {formatMoney(p.previousValue!)}</span>}
                        {last && <span>Sales so far</span>}
                      </span>
                      <span aria-hidden className={css.point} style={{bottom: pct + "%"}} />
                      {showValues ? (
                        <span
                          className={css.value}
                          style={{ bottom: `calc(${pct}% + .22rem)` }}
                          aria-hidden
                        >
                          {p.value === 0 ? "0" : formatCompactAxis(p.value)}
                        </span>
                      ) : null}
                      {chartMode === "bar" ? (
                        <span
                          data-sales-bar={p.value !== 0 ? true : undefined}
                          className={p.value !== 0 ? css.bar : css.barZero}
                          style={{
                            position: "absolute",
                            bottom: `${Math.min(pct, zero)}%`,
                            ...(p.value !== 0
                              ? { height: `${Math.abs(pct - zero)}%` }
                              : {}),
                          }}
                          aria-hidden
                        />
                      ) : null}
                    </span>
                    <span className={css.dayLabel} aria-hidden>
                      {showLabel ? label : ""}
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>
          {hasComparison ? (
            <div className={css.footRow}>
              <p
                className={css.comparisonLegend}
                title="The dotted line stops before today because today’s sales are partial"
              >
                <span aria-hidden="true" />
                Previous {days} days
              </p>
            </div>
          ) : null}
        </>
      )}
      <InsightStrip widget="salesTrend" />
    </section>
  );
}
