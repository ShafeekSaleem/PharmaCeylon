import Link from "next/link";
import type { ReactNode } from "react";
import { DISPLAY_LOCALE } from "@pharmaceylon/shared";
import css from "./branch-overview.module.css";

export function Figure({
  title,
  value,
  detail,
  icon,
  href,
}: {
  title: string;
  value: ReactNode;
  detail: ReactNode;
  icon: ReactNode;
  href?: string;
}) {
  const content = (
    <>
      <div className={css.figureHeader}>
        {title}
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
