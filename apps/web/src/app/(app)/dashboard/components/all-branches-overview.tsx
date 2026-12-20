"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useEvenColumns } from "../hooks/use-even-columns";
import { PerformanceFigures } from "./performance-figures";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  DISPLAY_LOCALE,
  formatDisplayTime,
  type CounterJournalSyncStatus,
  type DailyWorkResponse,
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
import {
  counterStatusRows,
  unsyncedSalesTotal,
  type CounterStatusRow,
} from "../lib/counter-status";
import { PaginationControls } from "./pagination-controls";
import { PrioritiesPanel } from "./priorities-panel";
import { BranchPerformanceCard } from "./branch-performance-card";
import { BranchesCountersCard } from "./branches-counters-card";
import { DayChange, Figure } from "./dashboard-figure";
import type { CustomerBreakdown } from "../hooks/use-customer-breakdown";
import type { PurchaseOrderListItem } from "@/app/(app)/purchasing/types";
import { SalesTrendCard } from "./sales-trend-card";
import { FILL_STEP_PX, useFillStepsContext } from "../hooks/use-fill-steps";
import {
  DeliveriesCard,
  upcomingDeliveries,
  type DeliveryRow,
} from "../widgets/deliveries-this-week";
import {
  type BusinessMargin,
  marginTotals,
  paymentMethodLabel,
} from "../widgets/business-money";
import { MoneyTodayCard } from "./money-today-card";
import { paymentMixShares } from "../widgets/owner-payment-mix";
import { paymentMixColor } from "../lib/payment-mix-colors";
import type {
  BranchPerformanceRow,
  FinancialSnapshot,
  SalesPulse,
} from "../hooks/use-dashboard-data";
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
} from "./customise-controls";
import dash from "../dashboard.module.css";
import css from "./branch-overview.module.css";
import layout from "./all-branches.module.css";
import list from "./widget-list.module.css";

/** Branches loaded at once. */
const PAGE_SIZE = 4;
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

/** Card order until someone changes it (Dec 19): four cards that fit one screen. Today's priorities
 * is always first and is not listed; Branches and counters and Deliveries this week are added in
 * Customise. */
export const DEFAULT_BRANCHES_CARDS: CardOrder = {
  wide: ["performance"],
  narrow: ["sales-trend", "money"],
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
 * branch. Key figures, then a 3-part area: the wide cards take two thirds and the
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
  const [workData, setWorkData] = useState<DailyWorkResponse | null>(null);
  const [month, setMonth] = useState<Map<string, BranchPerformanceRow> | null>(null);
  const onWorkData = useCallback(
    (response: DailyWorkResponse | null) => setWorkData(response),
    [],
  );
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
  const canReadMonth = permissionKeys.includes("analytics.view");
  const custom = useDashboardLayout(
    ownerReport ? "owner" : "manager",
    NO_CANVAS,
    "branches",
  );
  const editing = custom.isEditing;
  // Dec 20 review: cards level across the two columns and close in height end on one line.
  const wideColumn = useRef<HTMLDivElement>(null);
  const narrowColumn = useRef<HTMLDivElement>(null);
  useEvenColumns(wideColumn, narrowColumn, !editing);
  // On a tall screen the default view fills the window instead of ending in empty page (Dec 20).
  const fillSteps = useFillStepsContext();
  const fill = editing ? 0 : fillSteps;
  const prefs = custom.preferences;

  useEffect(() => {
    const abort = new AbortController();
    setLoading(true);
    setFailed(false);
    setPayables(null);
    setPayablesFailed(false);
    setMargin(null);
    setPulse(null);
    setMonth(null);
    if (canReadMonth) {
      void apiJson<{ branches: BranchPerformanceRow[] }>("/analytics/branch-performance", {
        signal: abort.signal,
      }).then(
        (res) => {
          if (abort.signal.aborted) return;
          setMonth(
            new Map(
              (res.branches ?? [])
                .filter((row) => assigned.has(row.branchId))
                .map((row) => [row.branchId, row]),
            ),
          );
        },
        () => undefined,
      );
    }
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
          "/reports/margin-by-product?period=today&scope=tenant",
          { signal: abort.signal },
        ).then((items) => {
          if (abort.signal.aborted) return;
          setMargin(marginTotals(items));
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
  }, [assigned, ownerReport, showDeliveries, refresh, canReadMonth]);

  const workByBranch = new Map(
    (workData?.branches ?? []).map((row) => [
      row.branchId,
      row,
    ]),
  );
  const rankValue = (row: BranchSnapshot) => row.sales?.sales ?? -Infinity;
  const ranked = [...rows].sort(
    (a, b) => rankValue(b) - rankValue(a) || a.name.localeCompare(b.name),
  );
  const counterRows = rows.flatMap((row) => row.counters ?? []);
  const unsynced = unsyncedSalesTotal(counterRows);
  const sales = rows.flatMap((row) => row.sales ?? []);
  const latestAsOf = sales.reduce<string | null>(
    (latest, row) => (row.asOf && (!latest || row.asOf > latest) ? row.asOf : latest),
    null,
  );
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
  const switchTo = (id: string | null | undefined) => {
    if (id && id !== branchId) setBranchId(id);
  };
  const openBranch = (id: string) => {
    switchTo(id);
    router.push("/dashboard");
  };
  const covered = (response: DailyWorkResponse) =>
    rows.length === 0 ||
    rows.every((row) =>
      response.branches?.some((b) => b.branchId === row.id && b.status === "ok"),
    );
  const title = ownerReport ? "All branches" : "My branches";
  /** The pharmacy's day, taken from its branches; they share one timezone in practice. */
  const headerZone = rows[0]?.timezone ?? undefined;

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
    { id: "branches-at-target", label: "At today's target", render: () => <PerformanceFigures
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

  const cards: Record<
    string,
    { title: string; width: "wide" | "narrow"; node: ReactNode }
  > = {
    performance: {
      title: "Branch performance",
      width: "wide",
      node: (
        <BranchPerformanceCard
          rows={rows.map((row) => ({
            id: row.id,
            name: row.name,
            timezone: row.timezone,
            sales: row.sales,
            stockouts: row.stock?.out ?? null,
            overdueWork:
              workByBranch.get(row.id)?.status === "ok"
                ? workByBranch.get(row.id)!.counts.overdue
                : null,
            lastCheckIn: row.counters?.length
              ? Math.max(0, ...row.counters.map((counter) => counter.lastSyncAt ?? 0)) || null
              : null,
          }))}
          month={month}
          ownerReport={Boolean(ownerReport)}
          canSetTargets={Boolean(ownerReport) && permissionKeys.includes("tenant.management")}
          onOpenBranch={openBranch}
          onSwitchBranch={switchTo}
        />
      ),
    },
    counters: {
      title: "Branches and counters",
      width: "wide",
      node: (
        <BranchesCountersCard
          rows={ranked}
          canManage={permissionKeys.includes("tenant.management")}
        />
      ),
    },
    "sales-trend": {
      title: "Sales, last 7 days",
      width: "narrow",
      node: (
        rows.length > 0 ? (
            <SalesTrendCard
              compact
              onOverviewSeries={setSeries}
              branchReport={ownerReport}
              analyticsBranchId={null}
              branches={rows}
              fallback={[]}
              refresh={refresh}
              extraHeight={fill * FILL_STEP_PX}
            />
          ) : null
      ),
    },
    money: {
      title: ownerReport ? "Money today" : "Expiring soon",
      width: "narrow",
      node: (
        ownerReport ? (
            <MoneyTodayCard
              titleId="branches-money-title"
              scopeLabel={branchesText(rows.length).replace("Across ", "")}
              asOf={latestAsOf ? `as of ${formatDisplayTime(latestAsOf, { timeZone: rows[0]?.timezone })}` : null}
              sales={sales.length ? { today: sum("sales"), yesterday: sum("previousSales") } : null}
              margin={margin}
              financial={payables}
              financialFailed={payablesFailed}
              payShares={paymentMixShares(
                (pulse?.paymentMix ?? []).map(({ method, value }) => ({
                  label: paymentMethodLabel(method),
                  value,
                  color: paymentMixColor(method),
                })),
              )}
              payPeriod={
                pulse?.paymentMixScope === "this_week"
                  ? "This week"
                  : pulse?.paymentMixScope === "this_month"
                    ? "This month"
                    : "Today"
              }
              reportsHref="/reports?category=profitability&report=gross-profit"
              canViewInvoices={
                permissionKeys.includes("purchasing.invoice") ||
                permissionKeys.includes("suppliers.pay")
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
      <div className={layout.columns}>
        <div className={layout.wide} ref={wideColumn}>
          <PrioritiesPanel
            branchId={branchId}
            refreshKey={String(refresh)}
            scope="branches"
            openHref="/dashboard?work=branches"
            onOpenItem={(item) => switchTo(item.branchId)}
            subtitleNote={(response) => (covered(response) ? "" : "Some branches missing")}
            onData={onWorkData}
            extraRows={fill}
          />
          {renderColumn("wide")}
        </div>
        <div className={layout.narrow} ref={narrowColumn}>{renderColumn("narrow")}</div>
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
