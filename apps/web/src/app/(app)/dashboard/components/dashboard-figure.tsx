import Link from "next/link";
import type { ReactNode } from "react";
import { DISPLAY_LOCALE } from "@pharmaceylon/shared";
import css from "./branch-overview.module.css";

export function Figure({
  title,
  value,
  detail,
  icon,
  trend,
  href,
}: {
  title: string;
  value: ReactNode;
  detail: ReactNode;
  icon: ReactNode;
  trend?: (number | undefined)[];
  href?: string;
}) {
  const content = (
    <>
      <div className={css.figureHeader}>
        <span>{title}</span>
        {trend && trend.length > 1 && trend.every(n => n != null && Number.isFinite(n)) &&
          <Spark values={trend as number[]} />}
        <span aria-hidden className={css.icon}>
          {icon}
        </span>
      </div>
      <strong className={css.figureValue}>{value}</strong>
      <div className={css.detail}>{detail}</div>
    </>
  );
  return href ? (
    <Link href={href} className={css.figure}>
      {content}
    </Link>
  ) : (
    <div className={css.figure}>{content}</div>
  );
}

export function DayChange({
  today,
  yesterday,
  label = "vs yesterday",
  title,
}: {
  today: number;
  yesterday: number;
  label?: string;
  title?: string;
}) {
  if (!Number.isFinite(today) || !Number.isFinite(yesterday)) return null;
  if (yesterday === 0 && today !== 0) {
    return <span className={css.dayChangeRow}>No activity yesterday</span>;
  }
  const change =
    yesterday === 0 ? 0 : (today - yesterday) / Math.abs(yesterday);
  const tone = change > 0 ? css.positive : change < 0 ? css.negative : "";
  const percent = new Intl.NumberFormat(DISPLAY_LOCALE, {
    style: "percent",
    signDisplay: "exceptZero",
    maximumFractionDigits: 1,
  }).format(change);

  return (
    <span className={css.dayChangeRow} title={title}>
      <span className={`${css.dayChange} ${tone}`}>{percent}</span>{" "}
      <span>{label}</span>
    </span>
  );
}

function Spark({values}: {values: number[]}) {
  const low = Math.min(...values);
  const high = Math.max(...values);
  if (low === high) return null;
  const points = values.map((value, index) =>
    [2 + index * 68 / (values.length - 1), 22 - 20 * (value - low) / (high - low)].join(",")
  ).join(" ");
  return <svg className={css.spark} viewBox="0 0 72 26" aria-hidden="true">
    <title>Last {values.length} days, including today</title>
    <polygon points={`2,26 ${points} 70,26`} fill="currentColor" opacity=".11"/>
    <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
  </svg>;
}
