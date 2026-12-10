"use client";

import { useEffect, useState } from "react";
import { DISPLAY_LOCALE, formatDayMonth } from "@pharmaceylon/shared";
import { apiJson } from "@/lib/auth-client";
import { withBranch } from "@/lib/api-branch";
import { formatMoney } from "@/app/(app)/inventory/utils";
import { useDashboardRefresh } from "../hooks/use-dashboard-refresh";
import { dashboardHref, usePosHidden } from "../lib/pos-links";
import { formatCompactAxis } from "./simple-charts";
import { DashboardWidgetLink } from "./dashboard-panel";
import css from "./sales-trend-card.module.css";

export type TrendDays = 7 | 14 | 30;
export type DailySales = { date?: string; label: string; value: number };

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
  compact = false,
}: {
  analyticsBranchId: string | null;
  compact?: boolean;
  /** The page's own 7-day trend, shown until (or if) the range read lands. */
  fallback: DailySales[];
}) {
  const refreshVersion = useDashboardRefresh();
  const posHidden = usePosHidden();
  const [days, setDays] = useState<TrendDays>(7);
  const [points, setPoints] = useState<DailySales[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    apiJson<{ salesTrend?: DailySales[]; salesTrend7d?: DailySales[] }>(
      withBranch(`/analytics/sales-pulse?days=${days}`, analyticsBranchId),
    )
      .then((res) => {
        if (!cancelled) setPoints(res.salesTrend ?? res.salesTrend7d ?? []);
      })
      .catch(() => {
        if (!cancelled) {
          setPoints(null);
          setFailed(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [days, analyticsBranchId, refreshVersion]);

  // The page's own 7-day trend stands in only for the 7-day range; other ranges show nothing
  // until their read lands.
  const shown = points ?? (days === 7 ? fallback : []);
  const max = Math.max(0, ...shown.map((p) => p.value));
  const magnitude = 10 ** Math.floor(Math.log10(max || 1));
  const ceiling =
    ([2, 4, 6, 8, 10].find((step) => step * magnitude >= max) ?? 10) *
    magnitude;
  const quiet = quietSince(shown, days);
  const showValues = days === 7;
  const labelEvery = days === 30 ? 5 : days === 14 ? 2 : 1;
  const reportHref = dashboardHref(
    `/reports?category=sales&report=sales-summary&scope=branch&days=${days}`,
    posHidden,
  );

  return (
    <section
      className={`${css.card} ${compact ? css.compact : ""}`}
      aria-labelledby="sales-trend-title"
    >
      <div className={css.head}>
        <div className={css.titleBlock}>
          <h2 id="sales-trend-title">Sales, last {days} days</h2>
          {quiet ? <p>{quiet}</p> : null}
        </div>
        <select
          className={css.rangeSelect}
          aria-label="Sales trend range"
          value={days}
          onChange={(event) => {
            const next = Number(event.target.value) as TrendDays;
            if (next === days) return;
            setPoints(null);
            setFailed(false);
            setDays(next);
          }}
        >
          {RANGES.map((n) => (
            <option key={n} value={n}>
              Last {n} days
            </option>
          ))}
        </select>
        {reportHref ? (
          <div className={css.report}>
            <DashboardWidgetLink href={reportHref}>
              Sales report
            </DashboardWidgetLink>
          </div>
        ) : null}
      </div>
      {failed && shown.length === 0 ? (
        <p className={css.empty} role="status">
          Sales trend unavailable. Refresh to try again.
        </p>
      ) : shown.length === 0 ? (
        <p className={css.empty}>Loading sales…</p>
      ) : (
        <div className={css.chart}>
          <span className={css.currency}>LKR</span>
          <div className={css.axis} aria-hidden="true">
            <span>{formatCompactAxis(ceiling)}</span>
            <span>{formatCompactAxis(ceiling / 2)}</span>
            <span>0</span>
          </div>
          <div className={css.gridlines} aria-hidden="true" />
          <ol
            className={css.bars}
            style={{
              gridTemplateColumns: `repeat(${shown.length}, minmax(0, 1fr))`,
            }}
          >
            {shown.map((p, i) => {
              const last = i === shown.length - 1;
              const label = dayBarLabel(p, last, days);
              const pct = (p.value / ceiling) * 100;
              const showLabel =
                last || (shown.length - 1 - i) % labelEvery === 0;
              return (
                <li
                  key={p.date ?? `${p.label}-${i}`}
                  className={css.day}
                  aria-label={`${label}: ${formatMoney(p.value)}`}
                >
                  <span className={css.plot}>
                    {showValues ? (
                      <span
                        className={css.value}
                        style={{ bottom: `calc(${pct}% + .22rem)` }}
                        aria-hidden
                      >
                        {p.value === 0 ? "0" : formatCompactAxis(p.value)}
                      </span>
                    ) : null}
                    <span
                      className={p.value > 0 ? css.bar : css.barZero}
                      style={p.value > 0 ? { height: `${pct}%` } : undefined}
                      aria-hidden
                    />
                  </span>
                  <span className={css.dayLabel} aria-hidden>
                    {showLabel ? label : ""}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
      )}
      {compact ? (
        <p className={css.partial}>
          Today’s bar includes recorded sales so far.
        </p>
      ) : null}
    </section>
  );
}
