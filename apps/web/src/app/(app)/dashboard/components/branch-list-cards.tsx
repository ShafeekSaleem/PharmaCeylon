"use client";

import { useState } from "react";
import Link from "next/link";
import type { WidgetInsight } from "@pharmaceylon/shared";
import { DashboardPanel } from "./dashboard-panel";
import { PaginationControls } from "./pagination-controls";
import {
  branchStockInsights,
  branchVisitsInsights,
  branchWorkInsights,
} from "../lib/card-insights";
import list from "./widget-list.module.css";

/** Rows per page, so the narrow cards stay short and page through the rest. */
const PAGE_SIZE = 3;

type Row = {
  id: string;
  name: string;
  /** What the badge says, e.g. "4 out of stock". */
  badge: string;
  tone: "late" | "soon" | "neutral";
};

/**
 * All branches (Dec 21): a narrow card that lists branches, worst first, each opening the page
 * that holds the rows behind its figure at that branch. Each card ends with its insight.
 */
function BranchListCard({
  title,
  subtitle,
  label,
  rows,
  href,
  empty,
  unavailable,
  insights,
  footerHref,
  footerLabel,
  onOpen,
}: {
  title: string;
  subtitle: string;
  label: string;
  rows: Row[];
  href: string;
  empty: string;
  unavailable: boolean;
  insights: WidgetInsight[];
  footerHref?: string;
  footerLabel?: string;
  onOpen: (id: string) => void;
}) {
  const [page, setPage] = useState(0);
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(page, pageCount - 1);
  const start = current * PAGE_SIZE;
  return (
    <DashboardPanel
      title={title}
      subtitle={subtitle}
      compact
      insights={insights}
      footerHref={footerHref}
      footerLabel={footerLabel}
    >
      {unavailable ? (
        <p className={list.empty}>Not available right now. Refresh to try again.</p>
      ) : rows.length === 0 ? (
        <p className={list.empty}>{empty}</p>
      ) : (
        <>
          <ul className={list.list} aria-label={label}>
            {rows.slice(start, start + PAGE_SIZE).map((row) => (
              <li key={row.id}>
                <Link className={list.row} href={href} onClick={() => onOpen(row.id)}>
                  <span className={list.rowTitle}>{row.name}</span>
                  <span
                    className={`${list.badge}${row.tone === "neutral" ? "" : ` ${list[row.tone]}`}`}
                  >
                    {row.badge}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {rows.length > PAGE_SIZE ? (
            <PaginationControls
              page={current}
              pageCount={pageCount}
              onPrev={() => setPage(current - 1)}
              onNext={() => setPage(current + 1)}
              rangeLabel={`${start + 1}–${Math.min(start + PAGE_SIZE, rows.length)} of ${rows.length} branches`}
            />
          ) : null}
        </>
      )}
    </DashboardPanel>
  );
}

type Branch = { id: string; name: string };

/** Items out of stock and running low at each branch. */
export function StockGapsCard({
  rows,
  onOpen,
}: {
  rows: Array<Branch & { stock: { out: number; low: number } | null }>;
  onOpen: (id: string) => void;
}) {
  const known = rows.flatMap((row) => (row.stock ? [{ ...row, ...row.stock }] : []));
  const short = known
    .filter((row) => row.out > 0 || row.low > 0)
    .sort((a, b) => b.out - a.out || b.low - a.low || a.name.localeCompare(b.name));
  return (
    <BranchListCard
      title="Stock gaps by branch"
      subtitle="Out of stock, then running low"
      label="Stock gaps by branch"
      rows={short.map((row) => ({
        id: row.id,
        name: row.name,
        badge: row.out > 0 ? `${row.out} out · ${row.low} low` : `${row.low} low`,
        tone: row.out > 0 ? "late" : "soon",
      }))}
      href="/inventory?view=out"
      empty="Every branch has its stock."
      unavailable={rows.length > 0 && known.length === 0}
      insights={branchStockInsights(known)}
      footerHref="/reports?category=inventory&report=stock-health"
      footerLabel="Stock health"
      onOpen={onOpen}
    />
  );
}

/** Tasks past their due time at each branch. */
export function OverdueWorkCard({
  rows,
  onOpen,
}: {
  rows: Array<Branch & { overdue: number | null }>;
  onOpen: (id: string) => void;
}) {
  const known = rows.flatMap((row) => (row.overdue == null ? [] : [{ ...row, overdue: row.overdue }]));
  const behind = known
    .filter((row) => row.overdue > 0)
    .sort((a, b) => b.overdue - a.overdue || a.name.localeCompare(b.name));
  return (
    <BranchListCard
      title="Overdue work by branch"
      subtitle="Tasks past their due time"
      label="Overdue work by branch"
      rows={behind.map((row) => ({
        id: row.id,
        name: row.name,
        badge: `${row.overdue} overdue`,
        tone: row.overdue >= 5 ? "late" : "soon",
      }))}
      href="/dashboard?work=branch&filter=overdue"
      empty="No branch has overdue work."
      unavailable={rows.length > 0 && known.length === 0}
      insights={branchWorkInsights(known)}
      footerHref="/dashboard?work=branches&filter=overdue"
      footerLabel="Daily work"
      onOpen={onOpen}
    />
  );
}

/** Customer visits today at each branch, busiest first. */
export function VisitsCard({
  rows,
  onOpen,
}: {
  rows: Array<Branch & { customers?: { total: number; walkIn: number } | null }>;
  onOpen: (id: string) => void;
}) {
  const known = rows.flatMap((row) => (row.customers ? [{ ...row, ...row.customers }] : []));
  const busy = known
    .filter((row) => row.total > 0)
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  return (
    <BranchListCard
      title="Visits by branch"
      subtitle="Customers served today"
      label="Visits by branch"
      rows={busy.map((row) => ({
        id: row.id,
        name: row.name,
        badge: `${row.total} ${row.total === 1 ? "visit" : "visits"}`,
        tone: "neutral",
      }))}
      href="/customers"
      empty="No visits recorded yet today."
      unavailable={rows.length > 0 && known.length === 0}
      insights={branchVisitsInsights(known)}
      onOpen={onOpen}
    />
  );
}
