import { DISPLAY_LOCALE, formatDisplayTime } from "@pharmaceylon/shared";
import { formatMoney } from "@/app/(app)/inventory/utils";
import type { DashboardData } from "../hooks/use-dashboard-data";
import { DayChange } from "./dashboard-figure";
import { DashboardWidgetLink } from "./dashboard-panel";
import { paymentMixShares } from "../widgets/owner-payment-mix";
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
  // Gross margin today, on the margin report's own sales (redesign, Dec 2026).
  const today = data.marginToday;
  const change = metrics ? metrics.sales - metrics.previousSales : 0;
  const payShares = data.paymentMixIsPlaceholder
    ? []
    : paymentMixShares(data.paymentMix ?? []);
  const payPeriod = data.paymentMixLabel ?? "Today";
  const payDescription = payShares
    .map((p) => `${p.label} ${p.pct.toFixed(0)} percent`)
    .join(", ");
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
        <div className={css.profitMetric}>
          <dt>Gross margin today</dt>
          <dd>
            {!marginFailed && today?.pct != null ? today.pct.toFixed(1) + "%" : "—"}
          </dd>
          <dd className={wide.metricNote}>
            {marginFailed || !today
              ? "No margin figures yet"
              : today.pct != null
                ? `${formatMoney(today.grossProfit)} on ${formatMoney(today.revenue)} sales`
                : "No sales yet today"}
          </dd>
        </div>
        <div className={wide.payMix}>
          <dt>
            How customers paid
            <span>{payPeriod}</span>
          </dt>
          {payShares.length > 0 ? (
            <dd>
              <span className={wide.payBar} role="img" aria-label={payDescription}>
                {payShares.map((p) => (
                  <i key={p.label} style={{ flexGrow: p.pct, background: p.color }} />
                ))}
              </span>
              <span className={wide.payLegend}>
                {payShares.map((p) => (
                  <span key={p.label} title={`${p.label} · ${formatMoney(p.value)}`}>
                    <i style={{ background: p.color }} aria-hidden />
                    {p.label} {p.pct.toFixed(0)}%
                  </span>
                ))}
              </span>
            </dd>
          ) : (
            <dd className={wide.metricNote}>
              No payments recorded {payPeriod.toLowerCase()}.
            </dd>
          )}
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
