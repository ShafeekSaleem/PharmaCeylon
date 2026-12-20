"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { DailyWorkItem, DailyWorkResponse } from "@pharmaceylon/shared";
import { IconReceipt } from "@/components/icons";
import { DashboardWidgetLink } from "./dashboard-panel";
import { PaginationControls } from "./pagination-controls";
import { useDailyWork } from "../hooks/use-daily-work";
import { dashboardHref } from "../lib/pos-links";
import { workLateness } from "../lib/work-groups";
import css from "./branch-overview.module.css";
import { InsightStrip, useVisibleWidgetInsights } from "./insight-strip";

const TABS = [
  ["due", "Due now"],
  ["approvals", "Needs my decision"],
  ["all", "All open"],
] as const;
export type PriorityTab = (typeof TABS)[number][0];

/** Today's priorities shows four rows a page on a typical screen (Dec 19). */
export const PRIORITIES_PAGE_SIZE = 4;
/** Rows on the shortest screen; a taller screen adds fill rows on top (Dec 20). */
export const PRIORITIES_BASE_ROWS = 3;
/** One row's height, the same as a fill step, so the list grows by exactly the space it fills. */
const ROW_PX = 48;

type Props = {
  /** The branch the request goes through (the top-bar branch). */
  branchId: string | null;
  refreshKey: string | null;
  /** All branches / My branches: one list across every branch the person runs. */
  scope?: "branches";
  openHref: string;
  /** The dashboard's own data could not load, so the list can't either. */
  unavailable?: boolean;
  onRetryUnavailable?: () => void;
  /** Called before a row's link opens, so the top bar can switch to that row's branch. */
  onOpenItem?: (item: DailyWorkItem) => void;
  /** A note beside the filter pills, such as "Some branches missing"; empty for none. */
  subtitleNote?: (response: DailyWorkResponse) => string;
  /** Hands the loaded page up, so All branches can read each branch's overdue count from it. */
  onData?: (response: DailyWorkResponse | null) => void;
  /** Extra rows that fill the empty space below the dashboard on a tall screen (Dec 20). */
  extraRows?: number;
};

/**
 * Today's priorities: the same card on Current branch and All branches (Dec 19). The tabs, rows,
 * pills and pager are identical; All branches adds the branch name to each row and reads every
 * branch the person runs.
 */
export function PrioritiesPanel({
  branchId,
  refreshKey,
  scope,
  openHref,
  unavailable = false,
  onRetryUnavailable,
  onOpenItem,
  subtitleNote,
  onData,
  extraRows = 0,
}: Props) {
  const [tab, setTab] = useState<PriorityTab>("due");
  // An insight under the list takes about a row's height, so the list gives one row back and the
  // card keeps its height (fit at 1440 x 900, Dec 20).
  const hasInsight = useVisibleWidgetInsights("priorities").length > 0;
  const pageSize = Math.max(2, PRIORITIES_BASE_ROWS + extraRows - (hasInsight ? 1 : 0));
  // The list keeps the height of a full page, so the card doesn't jump between tabs or pages and
  // the dashboard below it stays put (Dec 20).
  const bodyStyle = { minHeight: `${pageSize * ROW_PX}px` };
  const work = useDailyWork(branchId, refreshKey, "all", pageSize, {
    scope,
    deadline: tab === "due" ? "due" : undefined,
  });
  const selectTab = (key: PriorityTab) => {
    if (key === tab) return;
    setTab(key);
    work.selectFilter(key === "approvals" ? "approvals" : "all");
  };
  const response = work.data;
  const failedLoad = Boolean(work.error);
  useEffect(() => {
    onData?.(failedLoad ? null : response);
  }, [response, failedLoad, onData]);
  const ready = response && !work.error && !unavailable;
  const overdue = response?.counts.overdue ?? 0;
  const countByTab: Record<PriorityTab, number | undefined> = {
    due: overdue + (response?.dueToday ?? 0),
    approvals: response?.counts.approvals,
    all: response?.counts.all,
  };
  const noun = tab === "due" ? "due items" : "tasks";
  // The counts live on the pills (Dec 20); a note only says when some branches couldn't be read.
  const note = ready ? subtitleNote?.(response) ?? "" : "";
  const titleId = scope ? "branches-priorities" : "branch-priorities-title";

  return (
    <section
      className={`${css.panel} ${css.prioritiesPanel}`}
      id={scope ? undefined : "branch-priorities"}
      aria-labelledby={titleId}
    >
      <header className={`${css.header} ${css.prioritiesHeader}`}>
        <h2 id={titleId}>Today’s priorities</h2>
        <DashboardWidgetLink href={openHref}>Open Daily work</DashboardWidgetLink>
        <div role="group" aria-label="Filter priorities" className={css.tabs}>
          {TABS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={tab === key}
              onClick={() => selectTab(key)}
              title={
                key === "due" && ready
                  ? `${overdue} overdue and ${response.dueToday ?? 0} due later today`
                  : undefined
              }
            >
              {label}
              {ready ? ` · ${countByTab[key] ?? 0}` : ""}
            </button>
          ))}
        </div>
        {note ? <p className={css.prioritiesNote}>{note}</p> : null}
      </header>
      {work.error || unavailable ? (
        <div className={css.message} role="alert" style={bodyStyle}>
          Couldn’t load priorities.{" "}
          <button
            type="button"
            onClick={unavailable && onRetryUnavailable ? onRetryUnavailable : work.reload}
          >
            Try again
          </button>
        </div>
      ) : !response && work.loading ? (
        <p className={css.message} role="status" style={bodyStyle}>
          Loading priorities…
        </p>
      ) : response?.items.length ? (
        <ul className={css.tasks} style={bodyStyle}>
          {response.items.map((item) => {
            const timing = item.blocked
              ? { text: "Another approver needed", tone: "soon" }
              : workLateness(item, response.timezone, response.asOf);
            const href = dashboardHref(item.href);
            const detail = [
              scope ? item.branchName : null,
              item.reference,
              item.detail,
            ]
              .filter(Boolean)
              .join(" · ");
            return (
              <li key={`${item.branchId ?? ""}:${item.id}`}>
                <span className={css.taskIcon} aria-hidden>
                  <IconReceipt size={15} />
                </span>
                <div>
                  <strong>{item.title}</strong>
                  <div className={css.detail}>{detail}</div>
                </div>
                <span
                  className={
                    timing.tone === "late"
                      ? css.late
                      : timing.tone === "soon"
                        ? css.soon
                        : css.detail
                  }
                >
                  {timing.text}
                </span>
                {href ? (
                  <Link
                    className={css.action}
                    href={href}
                    onClick={() => onOpenItem?.(item)}
                  >
                    {item.blocked && scope ? "View request" : item.action}
                  </Link>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className={css.message} style={bodyStyle}>
          {tab === "due"
            ? "No overdue work or deadlines today."
            : "No work matches this view."}
        </p>
      )}
      {ready && response.total > response.pageSize ? (
        <div className={css.inlinePager}>
          <PaginationControls
            page={response.page - 1}
            pageCount={Math.ceil(response.total / response.pageSize)}
            onPrev={() => work.setPage(response.page - 1)}
            onNext={() => work.setPage(response.page + 1)}
            rangeLabel={`${(response.page - 1) * response.pageSize + 1}–${Math.min(response.page * response.pageSize, response.total)} of ${response.total} ${noun}${response.truncated ? "+" : ""}`}
          />
        </div>
      ) : ready && response.items.length ? (
        <footer className={css.footer}>
          Showing {response.items.length} of {response.total} {noun}
        </footer>
      ) : null}
      <InsightStrip widget="priorities" />
    </section>
  );
}
