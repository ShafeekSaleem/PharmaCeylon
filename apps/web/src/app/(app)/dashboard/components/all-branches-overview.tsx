"use client";

import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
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
  IconRefresh,
  IconUsers,
} from "@/components/icons";
import { lastHeardText } from "../../settings/counters/counter-status";
import { useDailyWork } from "../hooks/use-daily-work";
import {
  COUNTER_HEALTH_LABEL,
  COUNTER_HEALTH_WARN,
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
import { SignalsStrip, type Signal } from "./signals-strip";
import {
  DeliveriesCard,
  upcomingDeliveries,
  type DeliveryRow,
} from "../widgets/deliveries-this-week";
import {
  BusinessMoneyCard,
  type BusinessMargin,
} from "../widgets/business-money";
import type { FinancialSnapshot, SalesPulse } from "../hooks/use-dashboard-data";
import {
  dashboardDateTitle,
  dashboardRefreshLabel,
} from "./dashboard-header";
import { DashboardPanel } from "./dashboard-panel";
import { useDashboardLayout } from "../hooks/use-dashboard-layout";
import {
  resolveFigures,
  type CardOrder,
} from "../lib/dashboard-preferences";
import type { WidgetDef } from "../widgets/types";
import {
  CustomiseBanner,
  EditableCard,
  FigureSlots,
  LayoutNote,
  HiddenCards,
  SignalToggles,
} from "./customise-controls";
import dash from "../dashboard.module.css";
import css from "./branch-overview.module.css";
import layout from "./all-branches.module.css";
import list from "./widget-list.module.css";

/** Branches loaded at once, and branch cards per page in Branches and counters. */
const PAGE_SIZE = 4;
/** Rows per page in Today's priorities and Branch performance, as on the Current branch view. */
const LIST_PAGE_SIZE = 5;
/** Rows per page in the narrow cards. */
const NARROW_PAGE_SIZE = 3;

/** This view has no canvas, so its layout hook needs no widget catalog. */
const NO_CANVAS: WidgetDef[] = [];

/** Key figures until someone picks others in Customise. */
export const DEFAULT_BRANCHES_FIGURES = [
  "net-sales",
  "visits",
  "average-sale",
  "branches-at-target",
];

/** Card order until someone changes it. Today's priorities is always first and is not listed. */
export const DEFAULT_BRANCHES_CARDS: CardOrder = {
  wide: ["performance", "counters"],
  narrow: ["sales-trend", "money", "deliveries"],
};

type Sales = {
  sales: number;
  previousSales: number;
  completed: number;
  previousCompleted: number;
  dailyTarget: number | null;
  asOf: string;
};

type BranchSnapshot = TenantBranch & {
  sales: Sales | null;
  stock: DashboardStockMetrics | null;
  nearExpiry: number | null;
  customers: CustomerBreakdown["activity"] | null;
  deliveries: { due: number; overdue: number } | null;
  /** Open purchase orders that have an expected date; null when not loaded. */
  orders: PurchaseOrderListItem[] | null;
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
  const openOrders =
    orders.status === "fulfilled" && orders.value
      ? orders.value.filter(
          ({ status, expectedOn }) =>
            expectedOn && (status === "issued" || status === "partially_received"),
        )
      : null;
  const deliveryDates =
    openOrders?.map(({ expectedOn }) => expectedOn!.slice(0, 10)) ?? null;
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
    orders: openOrders,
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

/** Managers' narrow card in place of Money: batches expiring within 30 days, one row per branch. */
function ExpiringSoonCard({
  rows,
  onOpen,
}: {
  rows: BranchSnapshot[];
  onOpen: (id: string) => void;
}) {
  const [page, setPage] = useState(0);
  const known = rows.filter((row) => row.nearExpiry != null);
  const ranked = known
    .filter((row) => row.nearExpiry! > 0)
    .sort((a, b) => b.nearExpiry! - a.nearExpiry! || a.name.localeCompare(b.name));
  const pageCount = Math.max(1, Math.ceil(ranked.length / NARROW_PAGE_SIZE));
  const current = Math.min(page, pageCount - 1);
  const start = current * NARROW_PAGE_SIZE;
  return (
    <DashboardPanel
      title="Expiring soon"
      subtitle="Batches expiring within 30 days"
      compact
    >
      {known.length === 0 ? (
        <p className={list.empty}>Expiry data unavailable.</p>
      ) : ranked.length === 0 ? (
        <p className={list.empty}>Nothing expires in the next 30 days.</p>
      ) : (
        <>
          <ul className={list.list} aria-label="Expiring soon by branch">
            {ranked.slice(start, start + NARROW_PAGE_SIZE).map((row) => (
              <li key={row.id}>
                <Link
                  className={list.row}
                  href="/inventory/batches?nearExpiryDays=30"
                  onClick={() => onOpen(row.id)}
                >
                  <span className={list.rowTitle}>{row.name}</span>
                  <span className={`${list.badge} ${list.soon}`}>
                    {row.nearExpiry} {row.nearExpiry === 1 ? "batch" : "batches"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <PaginationControls
            page={current}
            pageCount={pageCount}
            onPrev={() => setPage(current - 1)}
            onNext={() => setPage(current + 1)}
            rangeLabel={`${start + 1}–${Math.min(start + NARROW_PAGE_SIZE, ranked.length)} of ${ranked.length} branches`}
          />
        </>
      )}
    </DashboardPanel>
  );
}

/**
 * The All branches view (owners) and My branches view (managers): the same skeleton as Current
 * branch. Key figures, then signals, then a 3-part area: the wide cards take two thirds and the
 * narrow cards one third, each column stacking its cards at their own heights so nothing leaves
 * a gap.
 */
export function AllBranchesOverview() {
  const { branchId, user, setBranchId } = useAuth();
  const { permissionKeys } = usePermissions();
  const router = useRouter();
  const [series, setSeries] = useState<import("./sales-trend-card").DailySales[]>([]);
  const [rows, setRows] = useState<BranchSnapshot[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [payables, setPayables] = useState<FinancialSnapshot | null>(null);
  const [payablesFailed, setPayablesFailed] = useState(false);
  const [margin, setMargin] = useState<BusinessMargin | null>(null);
  const [pulse, setPulse] = useState<SalesPulse | null>(null);
  const [moneyLoading, setMoneyLoading] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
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
  const showDeliveries = permissionKeys.includes("purchasing.view");
  const work = useDailyWork(branchId, String(refresh), "all", LIST_PAGE_SIZE, {
    scope: "branches",
    deadline: "due",
  });
  const custom = useDashboardLayout(
    ownerReport ? "owner" : "manager",
    NO_CANVAS,
    "branches",
  );
  const editing = custom.isEditing;
  const prefs = custom.preferences;

  useEffect(() => {
    const abort = new AbortController();
    setLoading(true);
    setFailed(false);
    setPayables(null);
    setPayablesFailed(false);
    setMargin(null);
    setPulse(null);
    if (ownerReport) {
      setMoneyLoading(true);
      void Promise.allSettled([
        apiJson<FinancialSnapshot>("/analytics/financial-snapshot", {
          signal: abort.signal,
        }).then((data) => {
          if (!abort.signal.aborted) setPayables(data);
        }, () => {
          if (!abort.signal.aborted) setPayablesFailed(true);
        }),
        apiJson<Array<{ revenue: string; margin: string }>>(
          "/reports/margin-by-product?days=30&scope=tenant",
          { signal: abort.signal },
        ).then((items) => {
          if (abort.signal.aborted || !items.length) return;
          const revenue = items.reduce((n, row) => n + Number(row.revenue), 0);
          const grossProfit = items.reduce((n, row) => n + Number(row.margin), 0);
          setMargin({
            pct: revenue !== 0 ? (grossProfit / revenue) * 100 : null,
            grossProfit,
          });
        }),
        apiJson<SalesPulse>("/analytics/sales-pulse", {
          signal: abort.signal,
        }).then((data) => {
          if (!abort.signal.aborted) setPulse(data);
        }),
      ]).finally(() => {
        if (!abort.signal.aborted) setMoneyLoading(false);
      });
    }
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
        if (!abort.signal.aborted) {
          setLoading(false);
          setUpdatedAt(new Date().toISOString());
        }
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
  const rankValue = (row: BranchSnapshot) => row.sales?.sales ?? -Infinity;
  const ranked = [...rows].sort(
    (a, b) => rankValue(b) - rankValue(a) || a.name.localeCompare(b.name),
  );
  const maxSales = Math.max(1, ...ranked.map((row) => row.sales?.sales ?? 0));
  const counterRows = rows.flatMap((row) => row.counters ?? []);
  const delayed = counterRows.filter((row) => row.health === "quiet").length;
  const needsLook = counterRows.filter((row) =>
    COUNTER_HEALTH_WARN.has(row.health),
  ).length;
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
  const lateOrders = deliveries.reduce((n, item) => n + item.overdue, 0);
  const coverage = (count: number) =>
    count < rows.length ? ` · ${count} of ${rows.length} branches` : "";
  const branchesText = (count: number) =>
    `Across ${count} ${count === 1 ? "branch" : "branches"}`;
  const salesDetail =
    sales.length < rows.length
      ? `Data for ${sales.length} of ${rows.length} branches`
      : "Sales unavailable";
  const pageCount = Math.ceil(rows.length / LIST_PAGE_SIZE);
  const page = Math.min(requestedPage, Math.max(0, pageCount - 1));
  const counterPageCount = Math.ceil(rows.length / PAGE_SIZE);
  const counterPage = Math.min(
    requestedCounterPage,
    Math.max(0, counterPageCount - 1),
  );
  const start = page * LIST_PAGE_SIZE;
  const counterStart = counterPage * PAGE_SIZE;
  const switchTo = (id: string | null | undefined) => {
    if (id && id !== branchId) setBranchId(id);
  };
  const openBranch = (id: string) => {
    switchTo(id);
    router.push("/dashboard");
  };
  const priorities = work.data;
  const covered =
    rows.length > 0 &&
    rows.every((row) => workByBranch.get(row.id)?.status === "ok");
  const title = ownerReport ? "All branches" : "My branches";
  /** The pharmacy's day, taken from its branches; they share one timezone in practice. */
  const headerZone = rows[0]?.timezone ?? undefined;

  const total = (values: number[]) =>
    values.length ? values.reduce((n, value) => n + value, 0) : null;
  const signals: Signal[] = [
    {
      key: "out",
      label: "Out of stock",
      value: total(stock.map((item) => item.out)),
      detail: `Products${coverage(stock.length)}`,
      tone: "danger",
    },
    {
      key: "low",
      label: "Low stock",
      value: total(stock.map((item) => item.low)),
      detail: `Below reorder level${coverage(stock.length)}`,
      tone: "warn",
    },
    {
      key: "expiry",
      label: "Expiring in 30 days",
      value: total(expiry),
      detail: `Batches${coverage(expiry.length)}`,
      tone: "warn",
    },
    {
      key: "deliveries",
      label: "Overdue deliveries",
      value: showDeliveries && deliveries.length ? lateOrders : null,
      detail: `Purchase orders${coverage(deliveries.length)}`,
      href: "/dashboard?work=branches&filter=overdue",
      tone: "danger",
    },
    {
      key: "counters",
      label: "Counters",
      value: rows.some((row) => row.counters != null) ? needsLook : null,
      detail: `Need a look · ${counterRows.length} in all`,
      href: "#branches-counters",
      tone: "warn",
    },
  ];

  const deliveryRows: DeliveryRow[] = rows
    .flatMap((row) =>
      upcomingDeliveries(row.orders ?? [], branchDateKey(row.timezone)).map(
        ({ order, timing }) => ({
          id: order.id,
          supplierName: order.supplier?.name ?? "Supplier",
          poNumber: order.poNumber,
          branchName: row.name,
          timing,
          onOpen: () => switchTo(row.id),
        }),
      ),
    )
    .sort((a, b) => a.timing.days - b.timing.days);

  const figureOptions: Array<{ id: string; label: string; render: () => ReactNode }> = [
    {
      id: "net-sales",
      label: "Net sales today",
      render: () => (
        <Figure
          title="Net sales today"
          trend={series.map((point) => point.value)}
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
      ),
    },
    {
      id: "visits",
      label: "Visits",
      render: () => (
        <Figure
          title="Visits"
          trend={
            customers.length === rows.length
              ? series.map((point) => point.visits)
              : undefined
          }
          icon={<IconUsers size={16} />}
          value={
            customers.length
              ? customers
                  .reduce((n, item) => n + item.total, 0)
                  .toLocaleString(DISPLAY_LOCALE)
              : "—"
          }
          detail={
            customers.length ? (
              <>
                <div title="Customers are counted separately at each branch.">
                  {branchesText(customers.length)}
                  {coverage(customers.length)}
                </div>
                <DayChange
                  today={customers.reduce((n, item) => n + item.total, 0)}
                  yesterday={customers.reduce(
                    (n, item) => n + (item.yesterdayToNow ?? item.yesterdayTotal),
                    0,
                  )}
                />
              </>
            ) : (
              "Customer activity unavailable"
            )
          }
        />
      ),
    },
    { id: "average-sale", label: "Average sale", render: () => <PerformanceFigures
          only="average"
          trend={series.map((point) =>
            point.completed ? point.value / point.completed : undefined,
          )}
          records={sales}
          branches={rows.length}
        /> },
    { id: "branches-at-target", label: "Branches at target", render: () => <PerformanceFigures
          only="target"
          trend={series.map((point) =>
            point.completed ? point.value / point.completed : undefined,
          )}
          records={sales}
          branches={rows.length}
        /> },
    {
      id: "completed-sales",
      label: "Completed sales",
      render: () => (
        <Figure
          title="Completed sales"
          icon={<IconBarChart size={16} />}
          value={sales.length ? sum("completed").toLocaleString(DISPLAY_LOCALE) : "—"}
          detail={
            sales.length ? (
              <DayChange
                today={sum("completed")}
                yesterday={sum("previousCompleted")}
              />
            ) : (
              salesDetail
            )
          }
        />
      ),
    },
    {
      id: "offline-sales",
      label: "Offline sales waiting",
      render: () => (
        <Figure
          title="Offline sales waiting"
          icon={<IconMapPin size={16} />}
          value={
            rows.some((row) => row.counters != null)
              ? (unsynced?.count ?? 0).toLocaleString(DISPLAY_LOCALE)
              : "—"
          }
          detail={
            unsynced
              ? `${formatMoney(unsynced.totalMinor / 100)} not yet synced`
              : "Every counter has synced"
          }
        />
      ),
    },
  ];
  const figureIds = resolveFigures(
    prefs.figures,
    DEFAULT_BRANCHES_FIGURES,
    figureOptions.map(({ id }) => id),
  );
  const shownSignals = signals.filter(
    (signal) => !prefs.hiddenSignals.includes(signal.key),
  );

  const cards: Record<
    string,
    { title: string; width: "wide" | "narrow"; node: ReactNode }
  > = {
    performance: {
      title: "Branch performance",
      width: "wide",
      node: (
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
                    <th>Net sales</th>
                    <th>vs yesterday</th>
                    <th>Target</th>
                    <th>Stockouts</th>
                    <th>Overdue</th>
                  </tr>
                </thead>
                <tbody>
                  {ranked.slice(start, start + LIST_PAGE_SIZE).map((row) => {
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
                              onClick={() => switchTo(row.id)}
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
                rangeLabel={`${start + 1}–${Math.min(start + LIST_PAGE_SIZE, rows.length)} of ${rows.length} branches`}
              />
            </div>
          </section>
      ),
    },
    counters: {
      title: "Branches and counters",
      width: "wide",
      node: (
        <section
            id="branches-counters"
            className={`${css.panel} ${css.branchCounterPanel}`}
            aria-labelledby="branches-counters-title"
          >
            <header className={css.header}>
              <div>
                <h2 id="branches-counters-title">Branches and counters</h2>
                <p>
                  {rows.length} {rows.length === 1 ? "branch" : "branches"} ·{" "}
                  {rows.every((row) => row.counters != null)
                    ? `${counterRows.length} counters`
                    : "Some counters unavailable"}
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
                  ? `${unsynced.count} offline sales waiting to sync · oldest report ${lastHeardText(unsynced.reportedAt, rows[0].timezone).toLowerCase()}`
                  : "No offline sales waiting to sync"}
              </p>
            ) : null}
            <div className={css.branchCounterGrid}>
              {ranked
                .slice(counterStart, counterStart + PAGE_SIZE)
                .map((row) => (
                  <BranchCounters key={row.id} row={row} />
                ))}
            </div>
            <PaginationControls
              page={counterPage}
              pageCount={counterPageCount}
              onPrev={() => setRequestedCounterPage(counterPage - 1)}
              onNext={() => setRequestedCounterPage(counterPage + 1)}
              rangeLabel={`${counterStart + 1}–${Math.min(counterStart + PAGE_SIZE, rows.length)} of ${rows.length} branches`}
            />
          </section>
      ),
    },
    "sales-trend": {
      title: "Sales, last 7 days",
      width: "narrow",
      node: (
        rows.length > 0 ? (
            <SalesTrendCard
              onOverviewSeries={setSeries}
              branchReport={ownerReport}
              analyticsBranchId={null}
              branches={rows}
              fallback={[]}
              refresh={refresh}
            />
          ) : null
      ),
    },
    money: {
      title: ownerReport ? "Money" : "Expiring soon",
      width: "narrow",
      node: (
        ownerReport ? (
            <BusinessMoneyCard
              financial={payables}
              financialFailed={payablesFailed}
              margin={margin}
              paymentMix={pulse?.paymentMix ?? []}
              paymentPeriod={
                pulse?.paymentMixScope === "this_week"
                  ? "This week"
                  : pulse?.paymentMixScope === "this_month"
                    ? "This month"
                    : "Today"
              }
              loading={moneyLoading}
            />
          ) : (
            <ExpiringSoonCard rows={ranked} onOpen={switchTo} />
          )
      ),
    },
    ...(showDeliveries
      ? {
          deliveries: {
            title: "Deliveries this week",
            width: "narrow" as const,
            node: (
        showDeliveries ? (
            <DeliveriesCard
              subtitle={`Purchase orders across ${title.toLowerCase()}`}
              loading={loading}
              unavailable={!loading && rows.length > 0 && rows.every((row) => row.orders === null)}
              rows={deliveryRows}
            />
          ) : null
      ),
          },
        }
      : {}),
  };
  const order = prefs.cards ?? DEFAULT_BRANCHES_CARDS;
  const column = (width: "wide" | "narrow") =>
    order[width].filter((key) => cards[key]?.width === width);
  const hiddenCards = Object.entries(cards)
    .filter(([key]) => !order.wide.includes(key) && !order.narrow.includes(key))
    .map(([key, card]) => ({ key, title: card.title, width: card.width }));
  const setOrder = (next: CardOrder) =>
    custom.updatePreferences({ ...prefs, cards: next });
  const moveCard = (width: "wide" | "narrow", key: string, step: -1 | 1) => {
    const list = column(width);
    const index = list.indexOf(key);
    const target = index + step;
    if (index < 0 || target < 0 || target >= list.length) return;
    const next = [...list];
    [next[index], next[target]] = [next[target]!, next[index]!];
    setOrder({ ...order, [width]: next });
  };
  const renderColumn = (width: "wide" | "narrow") =>
    column(width).map((key, index, list) => {
      const card = cards[key]!;
      return editing ? (
        <EditableCard
          key={key}
          title={card.title}
          width={width}
          first={index === 0}
          last={index === list.length - 1}
          onMove={(step) => moveCard(width, key, step)}
          onHide={() =>
            setOrder({ ...order, [width]: order[width].filter((k) => k !== key) })
          }
        >
          {card.node}
        </EditableCard>
      ) : (
        <Fragment key={key}>{card.node}</Fragment>
      );
    });

  return (
    <div className={layout.view}>
      <header className={css.overviewHeader}>
        <div>
          <h1>{title}</h1>
          <p className={css.detail}>
            {[
              dashboardDateTitle(new Date(), headerZone),
              rows.length
                ? ownerReport
                  ? `${rows.length} ${rows.length === 1 ? "branch" : "branches"}`
                  : `${rows.length} ${rows.length === 1 ? "branch" : "branches"} you manage`
                : ownerReport
                  ? "Every branch"
                  : "The branches you run",
              loading
                ? "Updating…"
                : updatedAt
                  ? dashboardRefreshLabel(updatedAt, headerZone)
                  : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <div className={dash.customizeBar}>
          {editing ? (
            <>
              <button
                type="button"
                className={dash.customizeBtn}
                onClick={() => void custom.resetToDefault()}
                disabled={custom.saving}
              >
                Reset to default
              </button>
              <button
                type="button"
                className={dash.customizeBtn}
                onClick={custom.discard}
              >
                Cancel
              </button>
              <button
                type="button"
                className={`${dash.customizeBtn} ${dash.customizeBtnPrimary}`}
                onClick={() => void custom.save()}
                disabled={!custom.isDirty || custom.saving}
              >
                {custom.saving ? "Saving…" : "Save layout"}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className={dash.headerQuietBtn}
                onClick={() => setRefresh((value) => value + 1)}
                disabled={loading}
              >
                <IconRefresh size={14} strokeWidth={2} aria-hidden />
                Refresh
              </button>
              <button
                type="button"
                className={dash.customizeBtn}
                onClick={() => custom.setIsEditing(true)}
                disabled={custom.loading}
              >
                Customise
              </button>
            </>
          )}
        </div>
      </header>
      {loading && !rows.length ? <p role="status">Loading branches…</p> : null}
      {failed ? (
        <p role="alert">Couldn’t load branch metrics. Refresh to try again.</p>
      ) : null}
      {editing ? (
        <CustomiseBanner view={title} otherView="Current branch" />
      ) : null}
      {editing ? (
        <FigureSlots
          options={figureOptions}
          value={figureIds}
          onChange={(next) => custom.updatePreferences({ ...prefs, figures: next })}
        />
      ) : (
        <section className={css.figures} aria-label={`${title} key figures`}>
          {figureIds.map((id) => (
            <Fragment key={id}>
              {figureOptions.find((option) => option.id === id)!.render()}
            </Fragment>
          ))}
        </section>
      )}
      {editing ? (
        <SignalToggles
          signals={signals}
          hidden={prefs.hiddenSignals}
          onChange={(next) =>
            custom.updatePreferences({ ...prefs, hiddenSignals: next })
          }
        />
      ) : (
        <SignalsStrip signals={shownSignals} label={`${title} signals`} />
      )}
      <div className={layout.columns}>
        <div className={layout.wide}>
          <section
            className={css.overviewListPanel}
            aria-labelledby="branches-priorities"
          >
            <header className={css.header}>
              <div>
                <h2 id="branches-priorities">Today’s priorities</h2>
                <p>
                  {counts
                    ? `${counts.overdue} overdue · ${counts.approvals} waiting for your decision${covered ? "" : " · some branches missing"}`
                    : rows.length
                      ? branchesText(rows.length)
                      : "Across your branches"}
                </p>
              </div>
              <div className={css.priorityActions}>
                <DashboardWidgetLink href="/dashboard?work=branches">
                  Open Daily work
                </DashboardWidgetLink>
              </div>
            </header>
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
                          onClick={() => switchTo(item.branchId)}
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
          {renderColumn("wide")}
        </div>
        <div className={layout.narrow}>{renderColumn("narrow")}</div>
      </div>
      {editing ? <LayoutNote /> : null}
      {editing ? (
        <HiddenCards
          cards={hiddenCards}
          onShow={(key) => {
            const width = cards[key]!.width;
            setOrder({ ...order, [width]: [...order[width], key] });
          }}
        />
      ) : null}
    </div>
  );
}
