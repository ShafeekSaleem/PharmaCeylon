"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  DailyWorkBranchSummary,
  DailyWorkItem,
  WorkCategory,
  WorkFilter,
} from "@pharmaceylon/shared";
import { DISPLAY_LOCALE } from "@pharmaceylon/shared";
import { IconCheck, IconChevronRight, IconRefresh } from "@/components/icons";
import { usePermissions } from "@/lib/permissions";
import { useAuth } from "@/lib/use-auth";
import { useDailyWork } from "../hooks/use-daily-work";
import {
  applyClientFilters,
  clientFiltersActive,
  EMPTY_CLIENT_FILTERS,
  pillToneClass,
  STAGE_LABELS,
  type DailyWorkClientFilters,
  type DailyWorkUrgency,
  URGENCY_LABELS,
} from "../lib/daily-work-client-filters";
import { formatWorkDeadline, updatedLabel } from "../lib/daily-work-deadline";
import {
  approvalPermissionKey,
  DAILY_WORK_CATEGORY_LABELS,
  priorityReason,
  taskStage,
  TASK_STAGE_LABELS,
  workCategoryLabel,
} from "../lib/daily-work-derivations";
import {
  readDailyWorkSession,
  writeDailyWorkSession,
} from "../lib/daily-work-session";
import { visibleDailyWorkResponse } from "../lib/daily-work-visibility";
import type { DashboardRole } from "../lib/dashboard-role";
import { WORK_PAGE_SIZE } from "../lib/fixed-layout";
import { dashboardHref, usePosHidden } from "../lib/pos-links";
import { DailyWorkDrawer } from "./daily-work-drawer";
import css from "./daily-work.module.css";
import type { TaskStage } from "../lib/daily-work-derivations";

const ROLE_COPY: Record<
  DashboardRole,
  { title: string; detail: string; action: string; href: string; permission: string }
> = {
  owner: {
    title: "Keep your business moving",
    detail: "Decisions and follow-ups for your active branch.",
    action: "Open purchasing",
    href: "/purchasing",
    permission: "purchasing.view",
  },
  manager: {
    title: "Make today run smoothly",
    detail: "Decisions and follow-ups for your active branch.",
    action: "Open stocktakes",
    href: "/stocktakes",
    permission: "stocktakes.use",
  },
  pharmacist: {
    title: "A clear view of your counter",
    detail: "Review prescriptions and keep stock safe to dispense.",
    action: "Open prescriptions",
    href: "/prescriptions",
    permission: "prescriptions.view",
  },
  cashier: {
    title: "Ready for your next customer",
    detail: "Pick up a held bill or head straight to the till.",
    action: "Open POS",
    href: "/pos",
    permission: "sales.pos_use",
  },
  inventory_clerk: {
    title: "Your stock work, in order",
    detail: "Continue counts, receive deliveries and resolve stock exceptions.",
    action: "Open receiving",
    href: "/purchasing",
    permission: "purchasing.receive",
  },
};

const VIEW_CHIPS: Array<{ key: WorkFilter; label: string }> = [
  { key: "all", label: "All work" },
  { key: "approvals", label: "Needs my decision" },
  { key: "mine", label: "Assigned to me" },
  { key: "overdue", label: "Overdue" },
  { key: "blocked", label: "Blocked" },
  { key: "counter", label: "At the counter" },
];

const MODULE_OPTIONS: WorkCategory[] = [
  "purchasing",
  "transfers",
  "returns",
  "stocktakes",
  "counter",
  "inventory",
];

function stagePillClass(stage: TaskStage): string {
  switch (stage) {
    case "blocked":
      return css.pillStageBlocked;
    case "recovery":
      return css.pillStageRecovery;
    case "needs_preparation":
      return css.pillStagePrep;
    case "pending_decision":
      return css.pillStageDecision;
    default:
      return css.pillStageReady;
  }
}

export function DailyWorkWorkspace({
  role,
  branchId,
  refreshKey,
  overview = false,
  onOverviewChange,
  embedded = false,
}: {
  role: DashboardRole;
  branchId: string | null;
  refreshKey: string | null;
  overview?: boolean;
  onOverviewChange?: (next: boolean) => void;
  embedded?: boolean;
}) {
  const session = useMemo(() => readDailyWorkSession(), []);
  const [clientFilters, setClientFilters] = useState<DailyWorkClientFilters>(
    session.clientFilters,
  );
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [summaryTableOpen, setSummaryTableOpen] = useState(overview);
  const [drawerItem, setDrawerItem] = useState<DailyWorkItem | null>(null);
  const { setBranchId } = useAuth();
  const posHidden = usePosHidden();
  const { permissionKeys, hasLoadedOnce } = usePermissions();
  const mayManage = permissionKeys.includes("tenant.management");

  const work = useDailyWork(
    branchId,
    refreshKey,
    session.filter,
    WORK_PAGE_SIZE,
    overview ? { scope: "branches", branchIds: clientFilters.branchIds.length ? clientFilters.branchIds : undefined } : undefined,
  );

  const data = useMemo(
    () =>
      work.data
        ? visibleDailyWorkResponse(work.data, mayManage, hasLoadedOnce)
        : null,
    [hasLoadedOnce, mayManage, work.data],
  );

  const timezone = data?.timezone ?? "Asia/Colombo";
  const asOf = data?.asOf ?? new Date().toISOString();
  const activeBranchName = data?.branchName ?? "Active branch";

  useEffect(() => {
    writeDailyWorkSession({
      filter: work.filter,
      clientFilters,
      overview,
    });
  }, [clientFilters, overview, work.filter]);

  const copy = ROLE_COPY[role];
  const headerHref = dashboardHref(copy.href, posHidden);

  const filters = useMemo(() => {
    if (!data) return VIEW_CHIPS;
    if (data.counterLive || work.filter === "counter") return VIEW_CHIPS;
    return VIEW_CHIPS.filter((c) => c.key !== "counter");
  }, [data, work.filter]);

  const filteredItems = useMemo(() => {
    if (!data) return [];
    return applyClientFilters(data.items, clientFilters, asOf, timezone);
  }, [asOf, clientFilters, data, timezone]);

  const { regularItems, blockedItems } = useMemo(() => {
    if (work.filter === "blocked") {
      return { regularItems: filteredItems, blockedItems: [] as DailyWorkItem[] };
    }
    if (work.filter !== "all") {
      return { regularItems: filteredItems, blockedItems: [] as DailyWorkItem[] };
    }
    const blocked = filteredItems.filter((i) => i.blocked);
    const rest = filteredItems.filter((i) => !i.blocked);
    return { regularItems: rest, blockedItems: blocked };
  }, [filteredItems, work.filter]);

  const dateLabel = new Date(asOf).toLocaleDateString(DISPLAY_LOCALE, {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: timezone,
  }).toUpperCase();

  const introDetail = overview
    ? `Decisions and follow-ups across your branches. Read only here: you can act at ${activeBranchName}, your active branch.`
    : copy.detail.replace("Kandy", activeBranchName);

  const branchSummaries = data?.branches ?? [];
  const loadedBranchCount = branchSummaries.filter((b) => b.status === "ok").length;
  const totalReadable = branchSummaries.length + (data?.notIncluded?.length ?? 0);

  const switchToBranch = useCallback(
    (targetId: string) => {
      setBranchId(targetId);
      onOverviewChange?.(false);
      setDrawerItem(null);
    },
    [onOverviewChange, setBranchId],
  );

  function renderAction(item: DailyWorkItem) {
    const itemBranch = item.branchId ?? branchId;
    const readOnly = overview && itemBranch !== branchId;
    if (readOnly && item.branchName) {
      return (
        <button
          type="button"
          className={css.switchBtn}
          onClick={() => switchToBranch(itemBranch!)}
        >
          Switch to {item.branchName}
        </button>
      );
    }
    const href = dashboardHref(item.href, posHidden);
    if (!href) return <span className={css.taskAction}>{item.action}</span>;
    if (overview && item.blocked) {
      return (
        <Link className={css.taskAction} href={href}>
          View request
        </Link>
      );
    }
    return (
      <Link className={css.taskAction} href={href}>
        {item.action}
        <IconChevronRight size={14} />
      </Link>
    );
  }

  function rowCells(item: DailyWorkItem, variant: "default" | "blocked" | "counter" | "decision") {
    const reason = priorityReason(item, asOf, timezone);
    const deadline = formatWorkDeadline(item, timezone, asOf);
    const stage = taskStage(item);
    const taskMeta = `${workCategoryLabel(item.category)} · ${item.reference} · ${item.detail.replace(/_/g, " ")}`;

    if (variant === "blocked") {
      return (
        <>
          <td>
            <div className={css.taskCellTitle}>{item.title}</div>
            <div className={css.taskCellMeta}>{taskMeta}</div>
          </td>
          {overview ? (
            <td>
              <strong>{item.branchName}</strong>
            </td>
          ) : null}
          <td>Your request needs another approver.</td>
          <td>Another user · returns.approve at {item.branchName ?? activeBranchName}</td>
          <td>
            {formatWorkDeadline(item, timezone, asOf).primary}
            <span className={css.deadlineSecondary}>Sri Lanka time</span>
          </td>
          <td>{renderAction(item)}</td>
        </>
      );
    }

    if (variant === "counter") {
      return (
        <>
          <td>
            <div className={css.taskCellTitle}>{item.title}</div>
            <div className={css.taskCellMeta}>
              Done in PharmaCeylon POS at {item.branchName ?? activeBranchName}
            </div>
          </td>
          {overview ? <td>{item.branchName}</td> : null}
          <td>
            <span className={`${css.pill} ${pillToneClass(reason.tone, css)}`}>
              {reason.label}
            </span>
          </td>
          <td>{item.branchName ?? activeBranchName}</td>
          <td>{item.status.replace(/_/g, " ")}</td>
          <td>
            <button
              type="button"
              className={css.taskAction}
              onClick={() => setDrawerItem(item)}
            >
              View details
            </button>
          </td>
        </>
      );
    }

    return (
      <>
        <td>
          <button
            type="button"
            className={css.clearFilters}
            onClick={() => setDrawerItem(item)}
          >
            <div className={css.taskCellTitle}>{item.title}</div>
          </button>
          <div className={css.taskCellMeta}>{taskMeta}</div>
        </td>
        {overview ? (
          <td>
            <strong>{item.branchName}</strong>
            <div
              className={
                item.branchId === branchId ? css.branchActive : css.branchViewOnly
              }
            >
              {item.branchId === branchId ? "Active" : "View only"}
            </div>
          </td>
        ) : null}
        <td>
          <span className={`${css.pill} ${pillToneClass(reason.tone, css)}`}>
            {reason.label}
          </span>
        </td>
        {variant !== "decision" ? (
          <td>
            <span
              className={
                deadline.overdue ? css.deadlinePrimaryOverdue : css.deadlinePrimary
              }
            >
              {deadline.primary}
            </span>
            <span className={css.deadlineSecondary}>{deadline.secondary}</span>
          </td>
        ) : null}
        {variant === "decision" ? (
          <>
            <td>
              <span
                className={
                  deadline.overdue ? css.deadlinePrimaryOverdue : css.deadlinePrimary
                }
              >
                {deadline.primary}
              </span>
              <span className={css.deadlineSecondary}>{deadline.secondary}</span>
            </td>
            <td>{approvalPermissionKey(item.kind)}</td>
          </>
        ) : (
          <>
            <td>
              <span className={`${css.pill} ${stagePillClass(stage)}`}>
                {TASK_STAGE_LABELS[stage]}
              </span>
            </td>
            {overview ? <td>{item.mine ? "You" : item.owner}</td> : null}
          </>
        )}
        <td>{renderAction(item)}</td>
      </>
    );
  }

  function renderBranchSummaryTable() {
    if (!overview || !data?.branches) return null;
    const rows = data.branches;
    return (
      <div className={css.branchSummaryWrap}>
        <table className={css.table}>
          <thead>
            <tr>
              <th>Branch</th>
              <th>Access</th>
              <th>All work</th>
              <th>Decision</th>
              <th>Assigned</th>
              <th>Overdue</th>
              <th>Blocked</th>
              <th>Counter</th>
              <th>Earliest deadline</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <BranchSummaryRow
                key={row.branchId}
                row={row}
                active={row.branchId === branchId}
                dimmed={
                  clientFilters.branchIds.length > 0 &&
                  !clientFilters.branchIds.includes(row.branchId)
                }
                onRetry={work.reload}
              />
            ))}
            {data.notIncluded?.map((row) => (
              <tr key={row.branchId}>
                <td>{row.branchName}</td>
                <td colSpan={8}>
                  <span className={`${css.pill} ${css.pillWarn}`}>Not included</span>{" "}
                  {row.branchName} · Your role there is {row.role}. {row.reason}
                </td>
                <td>—</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  const viewBanner = useMemo(() => {
    if (work.filter === "approvals" && overview) {
      const n = data?.counts.approvals ?? 0;
      return `${n} decision${n === 1 ? "" : "s"} you can make. You can decide at ${activeBranchName} now. At the other branches you can read them; switch branch to decide. Self-approval blockers are under Blocked.`;
    }
    if (work.filter === "mine") {
      return "Work you own or drafted. Team assignment comes later, so this view does not list work owned by a team label.";
    }
    if (work.filter === "blocked") {
      return "Blocked work can't be done by you yet. It is never counted as ready, and no decision action is offered.";
    }
    if (work.filter === "counter") {
      return "Done in PharmaCeylon POS at the branch. Web can't complete these steps.";
    }
    return null;
  }, [activeBranchName, overview, work.filter]);

  const categories = Object.entries(data?.categories ?? {}) as Array<
    [WorkCategory, number]
  >;
  const totalCat = categories.reduce((sum, [, n]) => sum + n, 0);
  const first = regularItems[0];

  return (
    <section className={css.workspace} aria-labelledby="daily-work-title">
      <header className={css.intro}>
        <div>
          <div className={css.eyebrow}>
            YOUR DAILY WORKSPACE
            {overview ? (
              <>
                <span>·</span> MY BRANCHES<span>·</span> {dateLabel}
              </>
            ) : (
              <>
                <span>·</span> {dateLabel}
              </>
            )}
          </div>
          <h1 id="daily-work-title">{copy.title}</h1>
          <p>{introDetail}</p>
          {overview ? (
            <p className={css.taskCellMeta}>
              My branches · {totalReadable} you can read. You can act at{" "}
              <strong>{activeBranchName}</strong> only.
            </p>
          ) : null}
        </div>
        {!overview && headerHref && permissionKeys.includes(copy.permission) ? (
          <Link href={headerHref} className={css.primary}>
            {copy.action}
            <IconChevronRight size={16} />
          </Link>
        ) : null}
      </header>

      <div className={`${css.body}${embedded ? ` ${css.bodyEmbedded}` : ""}`}>
        <div className={css.queue}>
          <div className={css.queueHeader}>
            <div>
              {!overview ? <h2>Today’s priorities</h2> : null}
              <p>{data ? updatedLabel(data.asOf, timezone) : null}</p>
            </div>
            <button
              className={css.refresh}
              type="button"
              aria-label="Refresh work queue"
              disabled={work.loading}
              onClick={work.reload}
            >
              <IconRefresh size={16} />
            </button>
          </div>

          <div className={css.controls}>
            <div className={css.filters} role="group" aria-label="Filter daily work">
              {filters.map(({ key, label }) => (
                <button
                  type="button"
                  key={key}
                  aria-pressed={work.filter === key}
                  onClick={() => work.selectFilter(key)}
                >
                  {label}
                  <span>{data?.counts[key] ?? "—"}</span>
                </button>
              ))}
            </div>
            {!overview ? (
              <label className={css.category}>
                <span className={css.srOnly}>Work category</span>
                <select
                  value={work.category}
                  onChange={(e) =>
                    work.selectCategory(e.target.value as WorkCategory | "")
                  }
                >
                  <option value="">All categories</option>
                  {(
                    Object.entries(DAILY_WORK_CATEGORY_LABELS) as Array<
                      [WorkCategory, string]
                    >
                  ).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <div className={css.filtersWrap}>
              <button
                type="button"
                className={css.filtersBtn}
                onClick={() => setFiltersOpen((v) => !v)}
                aria-expanded={filtersOpen}
              >
                Filters
              </button>
              {filtersOpen ? (
                <FiltersPanel
                  clientFilters={clientFilters}
                  branchOptions={branchSummaries}
                  onChange={setClientFilters}
                  onClose={() => setFiltersOpen(false)}
                />
              ) : null}
            </div>
          </div>

          {clientFiltersActive(clientFilters) ? (
            <div className={css.filterRow}>
              {clientFilters.branchIds.map((id) => {
                const name =
                  branchSummaries.find((b) => b.branchId === id)?.branchName ?? id;
                return (
                  <span key={id} className={css.filterPill}>
                    Branch: {name}
                    <button
                      type="button"
                      aria-label={`Remove branch ${name}`}
                      onClick={() =>
                        setClientFilters((f) => ({
                          ...f,
                          branchIds: f.branchIds.filter((x) => x !== id),
                        }))
                      }
                    >
                      ×
                    </button>
                  </span>
                );
              })}
              <button
                type="button"
                className={css.clearFilters}
                onClick={() => setClientFilters(EMPTY_CLIENT_FILTERS)}
              >
                Clear all
              </button>
            </div>
          ) : null}

          {data?.truncated ? (
            <div className={css.bannerWarn} role="status">
              More work exists than this page can list. Counts and filters apply to
              the loaded page only until server-side filters ship.
            </div>
          ) : null}
          {overview && loadedBranchCount < branchSummaries.length ? (
            <div className={css.bannerWarn} role="status">
              Showing {loadedBranchCount} of {branchSummaries.length} branches.
            </div>
          ) : null}
          {viewBanner ? <div className={css.bannerInfo}>{viewBanner}</div> : null}

          {overview ? (
            <div className={css.branchSummaryBar}>
              <span>
                Branch summary{" "}
                {branchSummaries
                  .map((b) => `${b.branchName} ${b.counts[work.filter] ?? 0}`)
                  .join(" · ")}
              </span>
              <button type="button" onClick={() => setSummaryTableOpen((v) => !v)}>
                {summaryTableOpen ? "Hide table" : "Show table"}
              </button>
            </div>
          ) : null}
          {summaryTableOpen ? renderBranchSummaryTable() : null}

          {work.error ? (
            <div className={css.error} role="alert">
              <strong>Work queue unavailable</strong>
              <p>{work.error}</p>
              <button type="button" onClick={work.reload}>
                Try again
              </button>
            </div>
          ) : null}

          {work.loading && !data ? (
            <div className={css.skeleton} role="status">
              Loading your priorities…
              {[0, 1, 2, 3].map((n) => (
                <div key={n} />
              ))}
            </div>
          ) : null}

          {!work.error && data ? (
            <>
              <div className={css.tableWrap} aria-busy={work.loading}>
                {regularItems.length === 0 && blockedItems.length === 0 ? (
                  <div className={css.empty}>
                    <IconCheck size={25} />
                    <strong>No work matches this view</strong>
                    <p>
                      {activeBranchName} has no {work.filter === "overdue" ? "overdue" : ""}{" "}
                      work. New and unfinished work will appear here automatically.
                    </p>
                    {work.filter !== "all" ? (
                      <button type="button" onClick={() => work.selectFilter("all")}>
                        Show all work
                      </button>
                    ) : null}
                  </div>
                ) : (
                  <table className={css.table}>
                    <thead>
                      <tr>
                        <th>Task</th>
                        {overview ? <th>Branch</th> : null}
                        <th>
                          {work.filter === "counter"
                            ? "Waiting"
                            : work.filter === "blocked"
                              ? "Why it is blocked"
                              : "Priority reason"}
                        </th>
                        {work.filter === "approvals" ? (
                          <>
                            <th>Deadline</th>
                            <th>You can decide because</th>
                          </>
                        ) : work.filter === "blocked" ? (
                          <>
                            <th>Who can unblock</th>
                            <th>Blocked since</th>
                          </>
                        ) : work.filter === "counter" ? (
                          <>
                            <th>Done where</th>
                            <th>Status</th>
                          </>
                        ) : (
                          <>
                            <th>Deadline</th>
                            <th>Task stage</th>
                          </>
                        )}
                        {overview && work.filter !== "approvals" && work.filter !== "blocked" && work.filter !== "counter" ? (
                          <th>Owner</th>
                        ) : null}
                        <th>Next step</th>
                      </tr>
                    </thead>
                    <tbody>
                      {regularItems.map((item) => (
                        <tr key={item.id}>
                          {rowCells(
                            item,
                            work.filter === "counter"
                              ? "counter"
                              : work.filter === "approvals"
                                ? "decision"
                                : "default",
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {blockedItems.length ? (
                  <>
                    <div className={css.blockedHeader}>
                      Blocked — can&apos;t be done yet ({blockedItems.length}) Another
                      approver is needed. Nothing here is counted as ready to do.
                    </div>
                    <table className={css.table}>
                      <tbody>
                        {blockedItems.map((item) => (
                          <tr key={item.id} className={css.blockedRow}>
                            {rowCells(item, "default")}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                ) : null}
              </div>
              <footer className={css.footer}>
                <span role="status">
                  {work.loading
                    ? "Updating…"
                    : overview
                      ? `${data.total ? (data.page - 1) * data.pageSize + 1 : 0}–${Math.min(data.page * data.pageSize, data.total)} of ${data.total} tasks · merged from ${branchSummaries.length || "all"} branches`
                      : `${data.total ? (data.page - 1) * data.pageSize + 1 : 0}–${Math.min(data.page * data.pageSize, data.total)} of ${data.total} tasks`}
                </span>
                <div>
                  <button
                    type="button"
                    disabled={work.loading || data.page <= 1}
                    onClick={() => work.setPage(data.page - 1)}
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={work.loading || data.page * data.pageSize >= data.total}
                    onClick={() => work.setPage(data.page + 1)}
                  >
                    Next
                  </button>
                </div>
              </footer>
            </>
          ) : null}
          {!overview && data && filteredItems.length > 0 ? (
            <div className={css.srOnly} aria-hidden>
              {filteredItems.map((item) => (
                <article key={item.id} />
              ))}
            </div>
          ) : null}
        </div>

        {!overview ? (
          <aside className={css.aside} aria-label="Daily workload summary">
            <div className={css.summary}>
              <span className={css.eyebrow}>WORKLOAD AT A GLANCE</span>
              <div className={css.total}>
                {work.error || !data ? "—" : totalCat}
                <span>tasks available to you</span>
              </div>
              {categories.length ? (
                <div className={css.bars}>
                  {categories.map(([category, count]) => (
                    <button
                      type="button"
                      key={category}
                      onClick={() => work.selectFilter("all")}
                    >
                      <span>
                        {workCategoryLabel(category)}
                        <strong>{count}</strong>
                      </span>
                      <i>
                        <b
                          style={{
                            width: `${Math.max(4, (count / Math.max(totalCat, 1)) * 100)}%`,
                          }}
                        />
                      </i>
                    </button>
                  ))}
                </div>
              ) : (
                <p className={css.note}>
                  Tasks clear when their workflow is completed. Updates every minute while this
                  page is visible.
                </p>
              )}
            </div>
            {!work.error && first ? (
              <div className={css.next}>
                <span className={css.eyebrow}>NEXT IN THIS VIEW</span>
                <h3>{first.title}</h3>
                <p>
                  {first.reference} · {first.detail.replace(/_/g, " ")}
                </p>
                <button type="button" className={css.clearFilters} onClick={() => setDrawerItem(first)}>
                  View details
                </button>
              </div>
            ) : null}
          </aside>
        ) : null}
      </div>

      {drawerItem ? (
        <DailyWorkDrawer
          item={drawerItem}
          activeBranchId={branchId ?? ""}
          activeBranchName={activeBranchName}
          timezone={timezone}
          asOf={asOf}
          onClose={() => setDrawerItem(null)}
          onSwitchBranch={switchToBranch}
        />
      ) : null}
    </section>
  );
}

function BranchSummaryRow({
  row,
  active,
  dimmed,
  onRetry,
}: {
  row: DailyWorkBranchSummary;
  active: boolean;
  dimmed: boolean;
  onRetry: () => void;
}) {
  const deadline = row.earliestDueAt
    ? formatWorkDeadline(
        { dueAt: row.earliestDueAt, category: "purchasing" } as DailyWorkItem,
        row.timezone ?? "Asia/Colombo",
        row.asOf,
      )
    : null;
  return (
    <tr className={dimmed ? css.summaryDim : undefined}>
      <td>{row.branchName}</td>
      <td>
        <span className={`${css.pill} ${active ? css.pillOk : css.pillInfo}`}>
          {active ? "Active · can act" : "View only"}
        </span>
      </td>
      <td>{row.status === "error" ? "—" : row.counts.all}</td>
      <td>{row.counts.approvals}</td>
      <td>{row.counts.mine}</td>
      <td>{row.counts.overdue}</td>
      <td>{row.counts.blocked}</td>
      <td>{row.counts.counter}</td>
      <td>
        {deadline ? (
          <>
            {deadline.primary}
            <span className={css.deadlineSecondary}>{deadline.secondary}</span>
          </>
        ) : (
          "—"
        )}
      </td>
      <td>
        {row.status === "error" ? (
          <>
            Couldn&apos;t load{" "}
            <button type="button" className={css.clearFilters} onClick={onRetry}>
              Retry
            </button>
          </>
        ) : (
          <span className={`${css.pill} ${css.pillOk}`}>Up to date</span>
        )}
      </td>
    </tr>
  );
}

function FiltersPanel({
  clientFilters,
  branchOptions,
  onChange,
  onClose,
}: {
  clientFilters: DailyWorkClientFilters;
  branchOptions: DailyWorkBranchSummary[];
  onChange: (next: DailyWorkClientFilters) => void;
  onClose: () => void;
}) {
  const toggleMulti = <T extends string>(
    key: keyof DailyWorkClientFilters,
    value: T,
    list: T[],
  ) => {
    const next = list.includes(value)
      ? list.filter((v) => v !== value)
      : [...list, value];
    onChange({ ...clientFilters, [key]: next });
  };

  return (
    <div className={css.filtersPanel} role="dialog" aria-label="Filters">
      <fieldset>
        <legend>Module</legend>
        <select
          multiple
          value={clientFilters.modules}
          onChange={(e) => {
            const selected = Array.from(e.target.selectedOptions).map(
              (o) => o.value as WorkCategory,
            );
            onChange({ ...clientFilters, modules: selected });
          }}
        >
          <option value="">All modules</option>
          {MODULE_OPTIONS.map((m) => (
            <option key={m} value={m}>
              {workCategoryLabel(m)}
            </option>
          ))}
        </select>
      </fieldset>
      <fieldset>
        <legend>Branch</legend>
        <select
          multiple
          value={clientFilters.branchIds}
          onChange={(e) => {
            const selected = Array.from(e.target.selectedOptions).map((o) => o.value);
            onChange({ ...clientFilters, branchIds: selected });
          }}
        >
          {branchOptions.map((b) => (
            <option key={b.branchId} value={b.branchId}>
              {b.branchName}
            </option>
          ))}
        </select>
      </fieldset>
      <fieldset>
        <legend>Task stage</legend>
        {(Object.keys(STAGE_LABELS) as TaskStage[]).map((stage) => (
          <label key={stage}>
            <input
              type="checkbox"
              checked={clientFilters.stages.includes(stage)}
              onChange={() =>
                toggleMulti("stages", stage, clientFilters.stages)
              }
            />{" "}
            {STAGE_LABELS[stage]}
          </label>
        ))}
      </fieldset>
      <fieldset>
        <legend>Urgency</legend>
        {(Object.keys(URGENCY_LABELS) as DailyWorkUrgency[]).map((u) => (
          <label key={u}>
            <input
              type="checkbox"
              checked={clientFilters.urgencies.includes(u)}
              onChange={() =>
                toggleMulti("urgencies", u, clientFilters.urgencies)
              }
            />{" "}
            {URGENCY_LABELS[u]}
          </label>
        ))}
      </fieldset>
      <p className={css.filtersPanelFoot}>
        Branch lists only branches you can read. Views stay in the chips above.
      </p>
      <div className={css.filtersPanelActions}>
        <button type="button" onClick={() => onChange(EMPTY_CLIENT_FILTERS)}>
          Clear
        </button>
        <button type="button" className={css.primary} onClick={onClose}>
          Apply
        </button>
      </div>
    </div>
  );
}