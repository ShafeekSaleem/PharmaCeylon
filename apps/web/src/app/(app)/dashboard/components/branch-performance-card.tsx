"use client";

import Link from "next/link";
import { useState } from "react";
import { DISPLAY_LOCALE } from "@pharmaceylon/shared";
import {
  IconAlertTriangle,
  IconChevronDown,
  IconChevronUp,
  IconEdit,
} from "@/components/icons";
import { formatMoney } from "@/app/(app)/inventory/utils";
import { lastHeardText } from "../../settings/counters/counter-status";
import { branchTrackStatus, monthPaceExpectedPct } from "../lib/branch-status";
import type { BranchPerformanceRow } from "../hooks/use-dashboard-data";
import { DashboardWidgetLink } from "./dashboard-panel";
import { PaginationControls } from "./pagination-controls";
import { ProgressBar } from "./progress-bar";
import panel from "./branch-overview.module.css";
import css from "./branch-performance.module.css";

/** Branch rows a page, so the default All branches view fits one screen (Dec 19). */
export const BRANCH_PERFORMANCE_PAGE_SIZE = 4;

export type BranchPerformanceInput = {
  id: string;
  name: string;
  timezone?: string | null;
  sales: { sales: number; previousSales: number; dailyTarget: number | null } | null;
  stockouts: number | null;
  overdueWork: number | null;
  /** Newest counter check-in, epoch ms; null when counters could not be read. */
  lastCheckIn: number | null;
};

type Props = {
  rows: BranchPerformanceInput[];
  /** This month against target, by branch id; null when the month read failed or isn't allowed. */
  month: Map<string, BranchPerformanceRow> | null;
  /** Owners see the link to the branch comparison report and to targets. */
  ownerReport: boolean;
  canSetTargets: boolean;
  onOpenBranch: (id: string) => void;
  onSwitchBranch: (id: string) => void;
};

type Status = ReturnType<typeof branchTrackStatus>;

const STATUS_TEXT: Record<Exclude<Status, "none">, string> = {
  on_track: "On track",
  at_risk: "At risk",
  below: "Below target",
};

function dayChange(today: number, previous: number): { text: string; tone: string } | null {
  if (previous === 0) return null;
  const delta = (today - previous) / Math.abs(previous);
  return {
    text: new Intl.NumberFormat(DISPLAY_LOCALE, {
      style: "percent",
      maximumFractionDigits: 0,
      signDisplay: "exceptZero",
    }).format(delta),
    tone: delta >= 0 ? css.up : css.down,
  };
}

/**
 * Branch performance (Dec 19): Team & Branch Snapshot's design with Branch performance's figures,
 * in one wide card. A strip of counts on top, then one row per branch with today's sales against
 * yesterday, this month against target, stockouts, overdue work and a status pill.
 */
export function BranchPerformanceCard({
  rows,
  month,
  ownerReport,
  canSetTargets,
  onOpenBranch,
  onSwitchBranch,
}: Props) {
  const [requestedPage, setPage] = useState(0);
  const expectedPace = monthPaceExpectedPct();
  const statusOf = (id: string): Status =>
    month ? branchTrackStatus(month.get(id)?.achievementPct ?? null, expectedPace) : "none";
  const ranked = [...rows].sort(
    (a, b) =>
      (b.sales?.sales ?? -Infinity) - (a.sales?.sales ?? -Infinity) ||
      a.name.localeCompare(b.name),
  );
  const best = month
    ? ranked.reduce<{ id: string | null; pct: number }>(
        (top, row) => {
          const pct = month.get(row.id)?.achievementPct;
          return pct != null && pct > top.pct ? { id: row.id, pct } : top;
        },
        { id: null, pct: -1 },
      ).id
    : null;
  const onTrack = rows.filter((row) => statusOf(row.id) === "on_track").length;
  const behind = rows.filter((row) => ["at_risk", "below"].includes(statusOf(row.id))).length;
  const salesToday = rows.reduce((total, row) => total + (row.sales?.sales ?? 0), 0);
  const pageCount = Math.max(1, Math.ceil(ranked.length / BRANCH_PERFORMANCE_PAGE_SIZE));
  const page = Math.min(requestedPage, pageCount - 1);
  const start = page * BRANCH_PERFORMANCE_PAGE_SIZE;

  return (
    <section className={`${panel.panel} ${css.card}`} aria-labelledby="branch-performance">
      <header className={panel.header}>
        <div>
          <h2 id="branch-performance">Branch performance</h2>
          <p>Today against yesterday at the same time · this month against target</p>
        </div>
        <div className={css.headerActions}>
          {canSetTargets ? (
            <Link href="/settings/branches#targets" className={css.targetsButton}>
              <IconEdit size={13} strokeWidth={1.75} aria-hidden />
              Set targets
            </Link>
          ) : null}
          {ownerReport ? (
            <DashboardWidgetLink href="/reports?category=sales&report=branch-sales">
              Compare branches
            </DashboardWidgetLink>
          ) : null}
        </div>
      </header>
      <dl className={css.stats}>
        <div>
          <dt>Branches</dt>
          <dd>{rows.length}</dd>
        </div>
        <div>
          <dt>Net sales today</dt>
          <dd>{rows.some((row) => row.sales) ? formatMoney(salesToday) : "—"}</dd>
        </div>
        <div>
          <dt>On track this month</dt>
          <dd className={css.good}>{month ? onTrack : "—"}</dd>
        </div>
        <div>
          <dt>Behind target</dt>
          <dd className={behind ? css.bad : undefined}>{month ? behind : "—"}</dd>
        </div>
      </dl>
      <div className={css.scroll}>
        <table className={css.table}>
          <thead>
            <tr>
              <th>Branch</th>
              <th>Net sales today</th>
              <th>This month</th>
              <th>Stockouts</th>
              <th>Overdue</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {ranked.slice(start, start + BRANCH_PERFORMANCE_PAGE_SIZE).map((row) => {
              const change = row.sales ? dayChange(row.sales.sales, row.sales.previousSales) : null;
              const monthRow = month?.get(row.id) ?? null;
              const pct = monthRow?.achievementPct ?? null;
              const status = statusOf(row.id);
              const tone =
                status === "on_track"
                  ? "success"
                  : status === "at_risk"
                    ? "warning"
                    : status === "below"
                      ? "danger"
                      : "primary";
              return (
                <tr key={row.id} className={row.id === best ? css.best : undefined}>
                  <td>
                    <button
                      type="button"
                      className={css.branch}
                      onClick={() => onOpenBranch(row.id)}
                    >
                      <span className={`${css.dot} ${css[`dot_${status}`] ?? ""}`} aria-hidden />
                      <span className={css.branchName}>{row.name}</span>
                      {row.id === best ? <span className={css.bestBadge}>Best</span> : null}
                    </button>
                    <span className={css.sub}>
                      {row.lastCheckIn
                        ? `Last check-in ${lastHeardText(row.lastCheckIn, row.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone).toLowerCase()}`
                        : "No counter check-in yet"}
                    </span>
                  </td>
                  <td>
                    {row.sales ? (
                      <>
                        <strong className={css.num}>{formatMoney(row.sales.sales)}</strong>
                        <span className={css.sub}>
                          {change ? (
                            <span className={`${css.change} ${change.tone}`}>{change.text}</span>
                          ) : null}
                          {change ? " vs yesterday" : "No sales yesterday"}
                        </span>
                      </>
                    ) : (
                      <span className={css.sub}>Unavailable</span>
                    )}
                  </td>
                  <td>
                    {pct != null ? (
                      <>
                        <ProgressBar
                          value={Math.min(100, Math.max(0, pct))}
                          label={`${pct.toFixed(0)}%`}
                          tone={tone}
                        />
                        <span className={css.sub}>
                          {formatMoney(monthRow!.monthSales)}
                          {monthRow!.targetAmount != null
                            ? ` of ${formatMoney(monthRow!.targetAmount)}`
                            : ""}
                        </span>
                      </>
                    ) : monthRow ? (
                      <>
                        <strong className={css.num}>{formatMoney(monthRow.monthSales)}</strong>
                        <span className={css.sub}>No target set</span>
                      </>
                    ) : (
                      <span className={css.sub}>—</span>
                    )}
                  </td>
                  <td className={css.num}>
                    {row.stockouts ? (
                      <Link
                        className={css.count}
                        href="/inventory?view=out"
                        aria-label={`View ${row.stockouts} stockouts at ${row.name}`}
                        onClick={() => onSwitchBranch(row.id)}
                      >
                        {row.stockouts}
                      </Link>
                    ) : (
                      (row.stockouts ?? "—")
                    )}
                  </td>
                  <td className={css.num}>{row.overdueWork ?? "—"}</td>
                  <td>
                    {status === "none" ? (
                      <span className={css.sub}>—</span>
                    ) : (
                      <span className={`${css.status} ${css[`status_${status}`]}`}>
                        {status === "on_track" ? (
                          <IconChevronUp size={12} strokeWidth={2.25} aria-hidden />
                        ) : status === "at_risk" ? (
                          <IconAlertTriangle size={11} strokeWidth={2.25} aria-hidden />
                        ) : (
                          <IconChevronDown size={12} strokeWidth={2.25} aria-hidden />
                        )}
                        {STATUS_TEXT[status]}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {ranked.length > BRANCH_PERFORMANCE_PAGE_SIZE ? (
        <div className={panel.inlinePager}>
          <PaginationControls
            page={page}
            pageCount={pageCount}
            onPrev={() => setPage(page - 1)}
            onNext={() => setPage(page + 1)}
            rangeLabel={`${start + 1}–${Math.min(start + BRANCH_PERFORMANCE_PAGE_SIZE, ranked.length)} of ${ranked.length} branches`}
          />
        </div>
      ) : null}
    </section>
  );
}
