import type { ReactNode } from "react";
import css from "../customers.module.css";

export type Metric = {
  label: string;
  value: string;
  sub?: string;
  icon: ReactNode;
  /** The line under it says money has gone unpaid too long. */
  alert?: boolean;
  /** Worth a look, not yet wrong: the line under it is amber. */
  warn?: boolean;
};

/** The figures staff look for first, in one strip, as on the product page. */
export function MetricStrip({ metrics, label = "At a glance" }: { metrics: Metric[]; label?: string }) {
  return (
    <dl className={css.metrics} aria-label={label}>
      {metrics.map((metric) => (
        <div key={metric.label} className={css.metric}>
          <dt>{metric.label}</dt>
          <dd>
            {metric.value}
            {metric.sub ? <span className={`${css.metricSub}${
                  metric.alert ? ` ${css.metricAlert}` : metric.warn ? ` ${css.metricWarn}` : ""
                }`}>{metric.sub}</span> : null}
          </dd>
          <span className={css.metricIcon} aria-hidden>
            {metric.icon}
          </span>
        </div>
      ))}
    </dl>
  );
}
