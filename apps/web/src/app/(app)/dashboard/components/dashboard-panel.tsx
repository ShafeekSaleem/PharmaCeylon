"use client";

import type { ReactNode } from "react";
import type { WidgetInsight, WidgetInsightWidget } from "@pharmaceylon/shared";
import Link from "next/link";
import { dashboardHref } from "../lib/pos-links";
import css from "../dashboard.module.css";
import { InsightStrip } from "./insight-strip";
import { WidgetTitleIcon } from "./widget-title-icon";
import { useScopedHref } from "../hooks/use-widget-insights";

/** Use one affordance for the primary destination of dashboard widgets. */
export function DashboardWidgetLink({
  href,
  children,
}: {
  href: string;
  children: string;
}) {
  const scoped = useScopedHref();
  return (
    <Link href={scoped(href)} className={css.panelFooterLink}>
      {children.trim().replace(/\s*→$/, "")} <span aria-hidden="true">→</span>
    </Link>
  );
}

type Props = {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  badge?: ReactNode;
  headerRight?: ReactNode;
  footerHref?: string;
  footerLabel?: string;
  footerMeta?: ReactNode;
  className?: string;
  children: ReactNode;
  compact?: boolean;
  /** Widget insights (Dec 20): which widget's notes to show under the body, if any. */
  insight?: WidgetInsightWidget;
  /** Notes the card works out from its own figures, for widgets the server doesn't cover. */
  insights?: WidgetInsight[];
};

export function DashboardPanel({
  title,
  subtitle,
  icon,
  badge,
  headerRight,
  footerHref: requestedFooterHref,
  footerLabel,
  footerMeta,
  className,
  children,
  compact,
  insight,
  insights,
}: Props) {
  const footerHref = dashboardHref(requestedFooterHref);

  return (
    <section
      className={`${css.panel}${compact ? ` ${css.panelCompact}` : ""}${className ? ` ${className}` : ""}`}
    >
      <header className={css.panelHeader}>
        <div className={css.panelTitleBlock}>
          <h2 className={css.panelTitle}>
            <WidgetTitleIcon title={title} icon={icon} />
            {title}
          </h2>
          {subtitle ? <p className={css.panelSubtitle}>{subtitle}</p> : null}
        </div>
        <div className={css.panelHeaderRight}>
          {badge}
          {headerRight}
          {footerHref && footerLabel ? (
            <DashboardWidgetLink href={footerHref}>
              {footerLabel}
            </DashboardWidgetLink>
          ) : null}
        </div>
      </header>
      <div className={css.panelBody}>{children}</div>
      {footerMeta ? (
        <footer className={css.panelFooter}>
          <span className={css.panelFooterMeta}>{footerMeta}</span>
        </footer>
      ) : null}
      {insight ? <InsightStrip widget={insight} fallback={insights} /> : null}
      {!insight && insights?.length ? <InsightStrip widget="card" items={insights} /> : null}
    </section>
  );
}
