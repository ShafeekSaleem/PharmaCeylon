import type { ReactNode } from "react";
import css from "../customers.module.css";

export type Metric = {
  label: string;
  value: string;
  sub?: string;
  icon: ReactNode;
  /** Money that has gone unpaid too long. */
  alert?: boolean;
};

/** The figures staff look for first, in one strip, as on the product page. */
export function MetricStrip({ metrics, label = "At a glance" }: { metrics: Metric[]; label?: string }) {
  return (
    <dl className={css.metrics} aria-label={label}>
      {metrics.map((metric) => (
        <div key={metric.label} className={css.metric}>
          <dt>{metric.label}</dt>
          <dd className={metric.alert ? css.metricAlert : undefined}>
            {metric.value}
            {metric.sub ? <span className={css.metricSub}>{metric.sub}</span> : null}
          </dd>
          <span className={css.metricIcon} aria-hidden>
            {metric.icon}
          </span>
        </div>
      ))}
    </dl>
  );
}
