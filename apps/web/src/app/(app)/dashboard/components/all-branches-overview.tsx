"use client";

import { useEffect, useMemo, useState } from "react";
import { PerformanceFigures } from "./performance-figures";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  DISPLAY_LOCALE,
  type CounterJournalSyncStatus,
  type DashboardStockMetrics,
  type TerminalCounterView,
} from "@pharmaceylon/shared";
import {
  apiJson,
  fetchTenantBranches,
  fetchTenantDisplayName,
  type TenantBranch,
} from "@/lib/auth-client";
import { useAuth } from "@/lib/use-auth";
import { branchDateKey } from "@/lib/branch-date";
import { withBranch } from "@/lib/api-branch";
import { usePermissions } from "@/lib/permissions";
import { formatMoney } from "@/app/(app)/inventory/utils";
import {
  IconBarChart,
  IconMapPin,
  IconUsers,
} from "@/components/icons";
import { lastHeardText } from "../../settings/counters/counter-status";
import { useDailyWork } from "../hooks/use-daily-work";
import {
  COUNTER_HEALTH_LABEL,
  counterStatusRows,
  unsyncedSalesTotal,
  type CounterStatusRow,
} from "../lib/counter-status";
import { DashboardWidgetLink } from "./dashboard-panel";
import { PaginationControls } from "./pagination-controls";
import { DayChange, Figure } from "./dashboard-figure";
import type { CustomerBreakdown } from "../hooks/use-customer-breakdown";
import type { PurchaseOrderListItem } from "@/app/(app)/purchasing/types";
import { dashboardHref } from "../lib/pos-links";
import { SalesTrendCard } from "./sales-trend-card";
import css from "./branch-overview.module.css";

const PAGE_SIZE = 4;

type Sales = {
  sales: number;
  previousSales: number;
  completed: number;
  previousCompleted: number;
  dailyTarget: number | null;
  asOf: string;
};

type SupplierPayables = {
  payablesOutstanding: number;
  payablesSupplierCount: number;
};

type BranchSnapshot = TenantBranch & {
  sales: Sales | null;
  stock: DashboardStockMetrics | null;
  nearExpiry: number | null;
  customers: CustomerBreakdown["activity"] | null;
  deliveries: { due: number; overdue: number } | null;
  counters: CounterStatusRow[] | null;
};

async function loadBranch(
  branch: TenantBranch,
  signal: AbortSignal,
  includeDeliveries: boolean,
): Promise<BranchSnapshot> {
  const options = { signal, headers: { "x-branch-id": branch.id } };
  const scoped = (path: string) => withBranch(path, branch.id);
  const [sales, stock, counters, journal, customers, expiry, orders] =
    await Promise.allSettled([
      apiJson<Sales>("/dashboard/performance-today", options),
      apiJson<DashboardStockMetrics>("/dashboard/stock-metrics", options),
      apiJson<TerminalCounterView[]>("/terminals/counters", options),
      apiJson<CounterJournalSyncStatus>(
        "/terminals/offline-journal/sync-status",
        options,
      ),
      apiJson<CustomerBreakdown>(
        scoped("/analytics/customer-breakdown"),
        options,
      ),
      apiJson<Array<{ qtyOnHand: number; expired: boolean }>>(
        "/inventory/batches?nearExpiryDays=30&includeZero=false",
        options,
      ),
      includeDeliveries
        ? apiJson<PurchaseOrderListItem[]>(
            "/purchasing/purchase-orders",
            options,
          )
        : Promise.resolve(null),
    ]);
  const deliveryDates =
    orders.status === "fulfilled" && orders.value
      ? orders.value.flatMap(({ status, expectedOn }) =>
          expectedOn && (status === "issued" || status === "partially_received")
            ? [expectedOn.slice(0, 10)]
            : [],
        )
      : null;
  const today = deliveryDates === null ? "" : branchDateKey(branch.timezone);
  return {
    ...branch,
    sales: sales.status === "fulfilled" ? sales.value : null,
    stock: stock.status === "fulfilled" ? stock.value : null,
    nearExpiry:
      expiry.status === "fulfilled"
        ? expiry.value.filter((batch) => batch.qtyOnHand > 0 && !batch.expired)
            .length
        : null,
    customers:
      customers.status === "fulfilled"
        ? (customers.value.activity ?? null)
        : null,
    deliveries:
      deliveryDates === null
        ? null
        : {
            due: deliveryDates.filter((date) => date === today).length,
            overdue: deliveryDates.filter((date) => date < today).length,
          },
    counters:
      counters.status === "fulfilled"
        ? counterStatusRows(
            counters.value,
            journal.status === "fulfilled" ? journal.value : null,
          )
        : null,
  };
}

function Comparison({ today, previous }: { today: number; previous: number }) {
  if (previous === 0) return <span title="No activity yesterday">—</span>;
  const delta = (today - previous) / Math.abs(previous);
  return (
    <span className={delta >= 0 ? css.positiveText : css.negativeText}>
      {new Intl.NumberFormat(DISPLAY_LOCALE, {
        style: "percent",
        maximumFractionDigits: 1,
        signDisplay: "exceptZero",
      }).format(delta)}
    </span>
  );
}

function BranchCounters({ row }: { row: BranchSnapshot }) {
  const [requestedPage, setPage] = useState(0);
  const counters = row.counters ?? [];
  const perPage = 3;
  const pageCount = Math.ceil(counters.length / perPage);
  const page = Math.min(requestedPage, Math.max(0, pageCount - 1));
  const offset = page * perPage;
  return (
    <article className={css.branchCounterCard}>
      <h3 className={css.branchCounterHeading}>
        <span className={css.icon} aria-hidden="true">
          <IconMapPin size={15} />
        </span>
        {row.name}
      </h3>
      {row.counters === null ? (
        <p className={css.detail}>Counter status unavailable</p>
      ) : counters.length ? (
        <ul className={css.branchCounters}>
          {counters.slice(offset, offset + perPage).map((counter) => (
            <li key={counter.registerId}>
              <div>
                <strong>{counter.label}</strong>
                <div className={css.detail}>
                  {counter.lastSyncAt == null
                    ? "No check-in"
                    : lastHeardText(counter.lastSyncAt, row.timezone)}
                </div>
              </div>
              <span
                className={`${css.counterPill} ${css[counter.health] ?? ""}`}
              >
                <span className={css.dot} aria-hidden />
                {counter.health === "quiet"
                  ? "Check-in delayed"
                  : COUNTER_HEALTH_LABEL[counter.health]}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className={css.detail}>No active counters</p>
      )}
      <PaginationControls
        page={page}
        pageCount={pageCount}
        onPrev={() => setPage(page - 1)}
        onNext={() => setPage(page + 1)}
        rangeLabel={`${offset + 1}–${Math.min(offset + perPage, counters.length)} of ${counters.length} counters`}
      />
    </article>
  );
}

export function AllBranchesOverview() {
  const { branchId, user, setBranchId } = useAuth();
  const { permissionKeys } = usePermissions();
  const router = useRouter();
  const [series, setSeries] = useState<import("./sales-trend-card").DailySales[]>([]);
  const [rows, setRows] = useState<BranchSnapshot[]>([]);
  const [pharmacy, setPharmacy] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [payables, setPayables] = useState<SupplierPayables | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [sort, setSort] = useState<"sales" | "stock" | "overdue">("sales");
  const [requestedPage, setRequestedPage] = useState(0);
  const [requestedCounterPage, setRequestedCounterPage] = useState(0);
  const assigned = useMemo(
    () =>
      new Set(
        user?.branchRoles
          .filter(({ role }) => role === "owner" || role === "manager")
          .map(({ branchId: id }) => id),
      ),
    [user],
  );
  const ownerReport =
    permissionKeys.includes("reports.view") &&
    assigned.size > 0 &&
    [...assigned].every((id) =>
      user?.branchRoles.some(
        (entry) => entry.branchId === id && entry.role === "owner",
      ),
    ) &&
    user?.branchRoles.every((entry) => assigned.has(entry.branchId));
  const showDeliveries =
    !ownerReport &&
    permissionKeys.includes("purchasing.view") &&
    Boolean(user?.branchRoles.some(({ role }) => role === "manager"));
  const work = useDailyWork(branchId, String(refresh), "all", PAGE_SIZE, {
    scope: "branches",
    deadline: "due",
  });

  useEffect(() => {
    const abort = new AbortController();
    setLoading(true);
    setFailed(false);
    setPayables(null);
    if (ownerReport) {
      void apiJson<SupplierPayables>("/analytics/financial-snapshot", {
        signal: abort.signal,
      })
        .then((data) => {
          if (!abort.signal.aborted) setPayables(data);
        })
        .catch(() => {});
    }
    void fetchTenantDisplayName()
      .then((name) => {
        if (!abort.signal.aborted) setPharmacy(name);
      })
      .catch(() => {});
    void fetchTenantBranches()
      .then(async (branches) => {
        const visible = branches.filter(({ id }) => assigned.has(id));
        const result: BranchSnapshot[] = [];
        for (
          let offset = 0;
          offset < visible.length && !abort.signal.aborted;
          offset += PAGE_SIZE
        ) {
          result.push(
            ...(await Promise.all(
              visible
                .slice(offset, offset + PAGE_SIZE)
                .map((branch) =>
                  loadBranch(branch, abort.signal, showDeliveries),
                ),
            )),
          );
        }
        if (!abort.signal.aborted) setRows(result);
      })
      .catch(() => {
        if (!abort.signal.aborted) setFailed(true);
      })
      .finally(() => {
        if (!abort.signal.aborted) setLoading(false);
      });
    return () => abort.abort();
  }, [assigned, ownerReport, showDeliveries, refresh]);

  const counts = work.error ? undefined : work.data?.counts;
  const workByBranch = new Map(
    (work.error ? [] : (work.data?.branches ?? [])).map((row) => [
      row.branchId,
      row,
    ]),
  );
  const rankValue = (row: BranchSnapshot) => {
    if (sort === "stock") return row.stock?.out ?? -Infinity;
    if (sort === "overdue") {
      const summary = workByBranch.get(row.id);
      return summary?.status === "ok" ? summary.counts.overdue : -Infinity;
    }
    return row.sales?.sales ?? -Infinity;
  };
  const ranked = [...rows].sort(
    (a, b) => rankValue(b) - rankValue(a) || a.name.localeCompare(b.name),
  );
  const maxSales = Math.max(1, ...ranked.map((row) => row.sales?.sales ?? 0));
  const counterRows = rows.flatMap((row) => row.counters ?? []);
  const delayed = counterRows.filter((row) => row.health === "quiet").length;
  const unsynced = unsyncedSalesTotal(counterRows);
  const sales = rows.flatMap((row) => row.sales ?? []);
  const sum = (
    key: "sales" | "completed" | "previousSales" | "previousCompleted",
  ) => sales.reduce((total, row) => total + row[key], 0);
  const customers = rows.flatMap((row) => row.customers ?? []);
  const stock = rows.flatMap((row) => row.stock ?? []);
  const expiry = rows.flatMap((row) => row.nearExpiry ?? []);
  const deliveries = showDeliveries
    ? rows.flatMap((row) => row.deliveries ?? [])
    : [];
  const dueOrders = deliveries.reduce((n, item) => n + item.due, 0);
  const lateOrders = deliveries.reduce((n, item) => n + item.overdue, 0);
  const coverage = (count: number) =>
    count < rows.length ? ` · ${count} of ${rows.length} branches` : "";
  const salesDetail =
    sales.length < rows.length
      ? `Data for ${sales.length} of ${rows.length} branches`
      : "Sales unavailable";
  const pageCount = Math.ceil(rows.length / PAGE_SIZE);
  const page = Math.min(requestedPage, Math.max(0, pageCount - 1));
  const counterPage = Math.min(
    requestedCounterPage,
    Math.max(0, pageCount - 1),
  );
  const start = page * PAGE_SIZE;
  const counterStart = counterPage * PAGE_SIZE;
  const openBranch = (id: string) => {
    if (id !== branchId) setBranchId(id);
    router.push("/dashboard");
  };
  const priorities = work.data;
  const covered =
    rows.length > 0 &&
    rows.every((row) => workByBranch.get(row.id)?.status === "ok");

  return (
    <>
      <header className={css.overviewHeader}>
        <div>
          <h1>All branches overview</h1>
          <p className={css.detail}>
            Today ·{" "}
            {rows.length
              ? `${rows.length} ${ownerReport ? "accessible" : "assigned"} branches`
              : "Accessible branches"}
          </p>
        </div>
        <button
          type="button"
          className={css.action}
          onClick={() => setRefresh((value) => value + 1)}
          disabled={loading}
        >
          Refresh
        </button>
      </header>
      {loading && !rows.length ? <p role="status">Loading branches…</p> : null}
      {failed ? (
        <p role="alert">Couldn’t load branch metrics. Refresh to try again.</p>
      ) : null}
      <section className={css.figures} aria-label="All branches key figures">
        <Figure
          title="Net sales today" trend={series.map(point => point.value)}
          icon={<IconBarChart size={16} />}
          value={sales.length ? formatMoney(sum("sales")) : "—"}
          detail={
            sales.length ? (
              <>
                <div>
                  {sum("completed").toLocaleString(DISPLAY_LOCALE)} completed
                  sales{coverage(sales.length)}
                </div>
                <DayChange
                  title="Compares sales as of the same local time yesterday"
                  today={sum("sales")}
                  yesterday={sum("previousSales")}
                />
              </>
            ) : (
              salesDetail
            )
          }
        />
        <Figure
          title="Visits" trend={customers.length === rows.length ? series.map(point => point.visits) : undefined}
          icon={<IconUsers size={16} />}
          value={
            customers.length
              ? customers
                  .reduce((total, item) => total + item.total, 0)
                  .toLocaleString(DISPLAY_LOCALE)
              : "—"
          }
          detail={
            customers.length ? (
              <>
                <div title="Customers are counted separately at each branch.">
                  Branch visits{coverage(customers.length)}
                </div>
                <DayChange
                  today={customers.reduce(
                    (total, item) => total + item.total,
                    0,
                  )}
                  yesterday={customers.reduce(
                    (total, item) => total + (item.yesterdayToNow ?? item.yesterdayTotal),
                    0,
                  )}
                />
              </>
            ) : (
              "Customer activity unavailable"
            )
          }
        />
        <PerformanceFigures trend={series.map(point => point.completed ? point.value / point.completed : undefined)} records={sales} branches={rows.length} />
        <div className={css.operations}>
          {stock.some(item => item.low > 0) && <span>{stock.reduce((n, item) => n + item.low, 0)} low stock{coverage(stock.length)}</span>}
          {expiry.some(count => count > 0) && <span>{expiry.reduce((n, count) => n + count, 0)} near expiry (30 days){coverage(expiry.length)}</span>}
        </div>
      </section>
      <div className={css.allOverviewGrid}>
        <section
          className={css.overviewListPanel}
          aria-labelledby="branches-priorities"
        >
          <header className={css.header}>
            <div>
              <h2 id="branches-priorities">Today’s priorities</h2>
              <p>
                {counts
                  ? `${counts.overdue} overdue · ${counts.approvals} awaiting decisions${covered ? "" : " · partial coverage"}`
                  : "Across accessible branches"}
              </p>
            </div>
            <div className={css.priorityActions}>
              <DashboardWidgetLink href="/dashboard?work=branches">
                Open Daily work
              </DashboardWidgetLink>
              {counts?.approvals ? (
                <DashboardWidgetLink href="/dashboard?work=branches&filter=approvals">
                  Pending approvals
                </DashboardWidgetLink>
              ) : null}
            </div>
          </header>
          <div className={css.operations}>
            {ownerReport && payables && payables.payablesOutstanding > 0 && <Link href="/dashboard?work=branches&filter=suppliers">{formatMoney(payables.payablesOutstanding)} ·
              <span>Outstanding payables · {payables.payablesSupplierCount} suppliers company-wide</span></Link>}
            {dueOrders > 0 && <Link href="/dashboard?work=branches">{dueOrders} due today</Link>}
            {lateOrders > 0 && <Link href="/dashboard?work=branches&filter=overdue" className={css.lateOrder}>{lateOrders} overdue {lateOrders === 1 ? "delivery" : "deliveries"}{coverage(deliveries.length)}</Link>}
          </div>
          {work.error ? (
            <p className={css.message} role="alert">
              Couldn’t load priorities.{" "}
              <button onClick={work.reload}>Try again</button>
            </p>
          ) : priorities?.items.length ? (
            <ul className={css.overviewPriorities}>
              {priorities.items.map((item) => (
                <li key={`${item.branchId}:${item.id}`}>
                  <div>
                    <strong>{item.title}</strong>
                    <div className={css.detail}>
                      {[item.branchName, item.detail]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </div>
                  <div className={css.priorityActions}>
                    <span className={item.overdue ? css.late : css.soon}>
                      {item.overdue ? "Overdue" : "Due today"}
                    </span>
                    {dashboardHref(item.href) ? (
                      <Link
                        className={css.textLink}
                        href={dashboardHref(item.href)!}
                        onClick={() => {
                          if (item.branchId && item.branchId !== branchId) {
                            setBranchId(item.branchId);
                          }
                        }}
                      >
                        {item.blocked ? "View request" : item.action} →
                      </Link>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className={css.message}>
              {work.loading
                ? "Loading priorities…"
                : "No overdue work or deadlines today."}
            </p>
          )}
          <div className={css.overviewPager}>
            {priorities && !work.error ? (
              <>
                {priorities.truncated ? (
                  <p className={css.coverageNotice}>
                    Some priorities are outside the current preview.
                  </p>
                ) : null}
                <PaginationControls
                  page={priorities.page - 1}
                  pageCount={Math.ceil(priorities.total / priorities.pageSize)}
                  onPrev={() => work.setPage(priorities.page - 1)}
                  onNext={() => work.setPage(priorities.page + 1)}
                  rangeLabel={`${(priorities.page - 1) * priorities.pageSize + 1}–${Math.min(priorities.page * priorities.pageSize, priorities.total)} of ${priorities.total} priorities`}
                />
              </>
            ) : null}
          </div>
        </section>
        {rows.length > 0 ? (
          <SalesTrendCard
            onOverviewSeries={setSeries}
            branchReport={ownerReport}
            analyticsBranchId={null}
            branches={rows}
            fallback={[]}
            refresh={refresh}
          />
        ) : null}
      </div>
      <section className={css.panel} aria-labelledby="branch-performance">
        <header className={css.header}>
          <div>
            <h2 id="branch-performance">Branch performance</h2>
            <p>Net sales in LKR · compared at the same time yesterday</p>
          </div>
          {ownerReport ? (
            <DashboardWidgetLink href="/reports?category=sales&report=branch-sales">
              Compare branches
            </DashboardWidgetLink>
          ) : null}
        </header>
        <div className={css.performanceScroll}>
          <table className={css.performanceTable}>
            <thead>
              <tr>
                <th>Branch</th>
                <th>{sort === "sales" ? "Net sales ↓" : "Net sales"}</th>
                <th>vs yesterday</th>
                <th>Target</th>
                <th>{sort === "stock" ? "Stockouts ↓" : "Stockouts"}</th>
                <th>{sort === "overdue" ? "Overdue ↓" : "Overdue"}</th>
              </tr>
            </thead>
            <tbody>
              {ranked.slice(start, start + PAGE_SIZE).map((row) => {
                const sync = Math.max(
                  0,
                  ...(row.counters?.map((counter) => counter.lastSyncAt ?? 0) ??
                    []),
                );
                const metrics = row.sales;
                const workSummary = workByBranch.get(row.id);
                return (
                  <tr key={row.id}>
                    <td>
                      <button
                        className={css.textLink}
                        type="button"
                        onClick={() => openBranch(row.id)}
                      >
                        {row.name} ›
                      </button>
                      <div className={css.detail}>
                        {sync
                          ? `Last check-in ${lastHeardText(sync, row.timezone)}`
                          : "Check-in unavailable"}
                      </div>
                    </td>
                    <td>
                      {metrics ? (
                        <>
                          <strong>
                            {metrics.sales.toLocaleString(DISPLAY_LOCALE, {
                              maximumFractionDigits: 2,
                            })}
                          </strong>
                          <div className={css.salesBar} aria-hidden>
                            <span
                              style={{
                                width: `${Math.max(0, (metrics.sales / maxSales) * 100)}%`,
                              }}
                            />
                          </div>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>
                      {metrics ? (
                        <Comparison
                          today={metrics.sales}
                          previous={metrics.previousSales}
                        />
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>
                      {metrics?.dailyTarget
                        ? `${Math.round((metrics.sales / metrics.dailyTarget) * 100)}%`
                        : "—"}
                    </td>
                    <td>
                      {row.stock?.out ? (
                        <Link
                          className={css.textLink}
                          href="/inventory?view=out"
                          aria-label={`View ${row.stock.out} stockouts at ${row.name}`}
                          onClick={() => {
                            if (row.id !== branchId) setBranchId(row.id);
                          }}
                        >
                          {row.stock.out}
                        </Link>
                      ) : (
                        (row.stock?.out ?? "—")
                      )}
                    </td>
                    <td>
                      {workSummary?.status === "ok"
                        ? workSummary.counts.overdue
                        : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className={css.overviewPager}>
          <PaginationControls
            page={page}
            pageCount={pageCount}
            onPrev={() => setRequestedPage(page - 1)}
            onNext={() => setRequestedPage(page + 1)}
            rangeLabel={`${start + 1}–${Math.min(start + PAGE_SIZE, rows.length)} of ${rows.length} branches`}
          />
        </div>
      </section>
      <section
        className={`${css.panel} ${css.branchCounterPanel}`}
        aria-labelledby="branches-counters"
      >
        <header className={css.header}>
          <div>
            <h2 id="branches-counters">Branches &amp; counters</h2>
            <p>
              {pharmacy ? `${pharmacy} · ` : ""}
              {rows.length} branches ·{" "}
              {rows.every((row) => row.counters != null)
                ? `${rows.reduce((total, row) => total + (row.counters?.length ?? 0), 0)} counters`
                : "Partial counter coverage"}
            </p>
          </div>
          {permissionKeys.includes("tenant.management") ? (
            <DashboardWidgetLink href="/settings/counters">
              Manage counters
            </DashboardWidgetLink>
          ) : null}
        </header>
        {rows.length > 0 ? (
          <p className={css.counterCoverage} role="status">
            {delayed ? `${delayed} delayed · ` : ""}
            {unsynced
              ? `${unsynced.count} offline sales reported pending sync · oldest report ${lastHeardText(unsynced.reportedAt, rows[0].timezone).toLowerCase()}`
              : "No pending offline sales reported"}
          </p>
        ) : null}
        <div className={css.branchCounterGrid}>
          {ranked.slice(counterStart, counterStart + PAGE_SIZE).map((row) => (
            <BranchCounters key={row.id} row={row} />
          ))}
        </div>
        <PaginationControls
          page={counterPage}
          pageCount={pageCount}
          onPrev={() => setRequestedCounterPage(counterPage - 1)}
          onNext={() => setRequestedCounterPage(counterPage + 1)}
          rangeLabel={`${counterStart + 1}–${Math.min(counterStart + PAGE_SIZE, rows.length)} of ${rows.length} branches`}
        />
      </section>
    </>
  );
}
