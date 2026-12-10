"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { dashboardHref, usePosHidden } from "../lib/pos-links";
import css from "../dashboard.module.css";

/** Use one affordance for the primary destination of dashboard widgets. */
export function DashboardWidgetLink({
  href,
  children,
}: {
  href: string;
  children: string;
}) {
  return (
    <Link href={href} className={css.panelFooterLink}>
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
}: Props) {
  const footerHref = dashboardHref(requestedFooterHref, usePosHidden());

  return (
    <section
      className={`${css.panel}${compact ? ` ${css.panelCompact}` : ""}${className ? ` ${className}` : ""}`}
    >
      <header className={css.panelHeader}>
        <div className={css.panelTitleBlock}>
          <h2 className={css.panelTitle}>
            {icon ? <span className={css.panelIcon}>{icon}</span> : null}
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
    </section>
  );
}
