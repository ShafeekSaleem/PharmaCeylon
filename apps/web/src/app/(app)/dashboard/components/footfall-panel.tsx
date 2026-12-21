"use client";

import { useEffect, useState } from "react";
import { withBranch } from "@/lib/api-branch";
import { useDashboardRefresh } from "../hooks/use-dashboard-refresh";
import { apiJson } from "@/lib/auth-client";
import { DashboardPanel } from "./dashboard-panel";
import { footfallInsights } from "../lib/card-insights";
import { PeriodToggle } from "./period-toggle";
import { FootfallIntensityChart, type FootfallPoint } from "./simple-charts";
import css from "../dashboard.module.css";
import { reportDaysFor } from "../lib/dashboard-links";

type Period = "today" | "week";

type FootfallResponse = {
  unit: string;
  labels: string[];
  values: Array<number | null>;
  reference: number[];
  referenceLabel: string;
  peakIndex: number | null;
  peakLabel: string | null;
  totalSoFar: number;
};

const PERIOD_OPTIONS = [
  { value: "today", label: "Today" },
  { value: "week", label: "This week" },
] as const;

type Props = {
  branchId?: string | null;
  title?: string;
};

export function FootfallPanel({ branchId, title = "Footfall" }: Props) {
  const [period, setPeriod] = useState<Period>("today");
  const [data, setData] = useState<FootfallResponse | null>(null);
  const refreshVersion = useDashboardRefresh();
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setFailed(false);
    void apiJson<FootfallResponse>(
      withBranch(`/analytics/footfall?period=${period}`, branchId),
    )
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
        if (!cancelled) setData(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [period, branchId, refreshVersion]);

  const points: FootfallPoint[] = data
    ? data.labels.map((label, i) => ({
        label,
        value: data.values[i] ?? null,
        reference: data.reference[i] ?? 0,
      }))
    : [];

  return (
    <DashboardPanel
      title={title}
      compact
      insights={data && period === "today" ? footfallInsights(data) : []}
      footerHref={`/reports?category=sales&report=sales-summary&days=${reportDaysFor(period)}`}
      footerLabel="View sales report →"
      headerRight={
        <PeriodToggle
          aria-label="Footfall period"
          value={period}
          options={PERIOD_OPTIONS}
          onChange={(v) => setPeriod(v as Period)}
        />
      }
    >
      {loading && !data ? (
        <p className={css.emptyState}>Loading footfall…</p>
      ) : failed ? (
        <p className={css.emptyState} role="status">
          Data unavailable. Refresh the dashboard to try again.
        </p>
      ) : !data || points.length === 0 ? (
        <p className={css.emptyState}>No footfall data yet.</p>
      ) : (
        <>
          <FootfallIntensityChart
            points={points}
            peakIndex={data.peakIndex}
            unit={data.unit}
            height={168}
          />
          <div className={`${css.chartLegend} ${css.chartLegendCenter}`}>
            <span>
              <i className={css.chartLegendSwatch_quiet} />
              Quieter
            </span>
            <span>
              <i className={css.chartLegendSwatch_busy} />
              Busier
            </span>
            <span>
              <i className={css.chartLegendDash} />
              {data.referenceLabel}
            </span>
          </div>
        </>
      )}
    </DashboardPanel>
  );
}
