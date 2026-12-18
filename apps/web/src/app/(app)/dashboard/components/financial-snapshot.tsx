import { DISPLAY_LOCALE, formatDisplayTime } from "@pharmaceylon/shared";
import { formatMoney } from "@/app/(app)/inventory/utils";
import type { DashboardData } from "../hooks/use-dashboard-data";
import { DayChange } from "./dashboard-figure";
import { DashboardWidgetLink } from "./dashboard-panel";
import css from "./branch-overview.module.css";
import wide from "./financial-snapshot.module.css";

export function FinancialSnapshot({
  data,
  financial,
  marginFailed,
}: {
  data: DashboardData;
  financial: DashboardData["financial"];
  marginFailed: boolean;
}) {
  const metrics = data.netSalesToday;
  const profitReady = !marginFailed && data.hasMarginData;
  const change = metrics ? metrics.sales - metrics.previousSales : 0;
  const scale = metrics
    ? Math.max(Math.abs(metrics.sales), Math.abs(metrics.previousSales), 1)
    : 1;
  return (
    <section className={css.panel} aria-labelledby="branch-financial-title">
      <header className={css.header}>
        <div>
          <h2 id="branch-financial-title">Sales and money today</h2>
          <p>{data.branchName || "This branch"} · today and yesterday at the same time</p>
        </div>
        <DashboardWidgetLink href="/reports?category=profitability&report=gross-profit&scope=branch">
          Financial reports
        </DashboardWidgetLink>
      </header>
      <div className={wide.columns}>
      <div className={css.comparison}>
        {metrics ? (
          <>
            <div className={css.salesLine}>
              <b>Net sales today</b>
              {metrics.asOf && (
                <span>
                  As of{" "}
                  {formatDisplayTime(metrics.asOf, {
                    timeZone: data.salesMetrics?.timezone,
                  })}
                </span>
              )}
            </div>
            <div className={css.salesHeadline}>
              <strong>{formatMoney(metrics.sales)}</strong>
              <DayChange
                today={metrics.sales}
                yesterday={metrics.previousSales}
                label=""
              />
            </div>
            {(
              [
                ["Today", metrics.sales],
                ["Yesterday", metrics.previousSales],
              ] as const
            ).map(([day, value]) => (
              <div key={day} data-comparison-day={day} className={css.comparisonBar} tabIndex={0} title={day + " · " + formatMoney(value)}>
                {day}
                <span aria-hidden>
                  <i
                    style={{
                      width: (Math.abs(value) / scale) * 100 + "%",
                      background:
                        value < 0
                          ? "var(--pc-alert-error-text)"
                          : day === "Today"
                            ? "var(--pc-primary)"
                            : "var(--ui-line-strong)",
                    }}
                  />
                </span>
                <b>
                  {value.toLocaleString(DISPLAY_LOCALE, {
                    maximumFractionDigits: 2,
                  })}
                </b>
              </div>
            ))}
            <div className={css.salesNote} data-down={change < 0}>
              {change === 0
                ? "Sales match yesterday at this time."
                : `Sales are ${change > 0 ? "up" : "down"} ${formatMoney(Math.abs(change))} vs yesterday at the same time.`}
            </div>
          </>
        ) : (
          <span>Sales comparison unavailable</span>
        )}
      </div>
      <dl className={css.financeMetrics}>
        <div className={css.profitPair}>
          <div className={css.profitMetric}>
            <dt>Gross profit · 30 days</dt>
            <dd>{profitReady ? formatMoney(data.ownerGrossProfit30d) : "—"}</dd>
          </div>
          <div className={css.profitMetric}>
            <dt>Gross margin · 30 days</dt>
            <dd>
              {profitReady && data.marginPct != null
                ? data.marginPct.toFixed(1) + "%"
                : "—"}
            </dd>
          </div>
        </div>
        <div className={css.financeMetric}>
          <dt>Outstanding customer credit</dt>
          <dd>
            {financial
              ? formatMoney(financial.receivablesOutstanding)
              : "Unavailable"}
          </dd>
        </div>
      </dl>
      </div>
    </section>
  );
}
