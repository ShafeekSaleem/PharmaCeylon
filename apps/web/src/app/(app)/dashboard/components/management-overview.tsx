"use client";

import { useEffect, useMemo, useState, useRef, type ReactNode } from "react";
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
import type { StockListResponse } from "../../inventory/types";
import {
  IconActivity,
  IconBanknote,
  IconBarChart,
  IconBox,
  IconCalendar,
  IconChevronRight,
  IconClipboardList,
  IconFilter,
  IconInfo,
  IconPackage,
  IconReceipt,
  IconRefresh,
  IconTarget,
  IconUsers,
  IconTruck,
  IconX,
} from "@/components/icons";

import { useDailyWork } from "../hooks/use-daily-work";
import {
  COUNTER_HEALTH_WARN,
  counterStatusRows,
  unsyncedSalesTotal,
  type CounterStatusRow,
} from "../lib/counter-status";

import { PaginationControls } from "./pagination-controls";

import type { CustomerBreakdown } from "../hooks/use-customer-breakdown";
import type { PurchaseOrderListItem } from "@/app/(app)/purchasing/types";
import { dashboardHref } from "../lib/pos-links";
import { type DailySales, SalesTrendCard } from "./sales-trend-card";
import { InsightWidget } from "./insight-widget";
import { available } from "../lib/overview-layout";
import { OverviewEditor } from "./overview-editor";
import { Connectivity, PendingApprovals } from "./overview-extras";
import {
  defaults,
  normalise,
  pack,
  type OverviewLayout,
  type WidgetId,
} from "../lib/overview-layout";
import css from "./management.module.css";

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
  stockValue: string | null;
  dead: number | null;
  lowItems: StockListResponse["items"];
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
  current: boolean,
  reports: boolean,
): Promise<BranchSnapshot> {
  const options = { signal, headers: { "x-branch-id": branch.id } };
  const scoped = (path: string) => withBranch(path, branch.id);
  const [
    sales,
    stock,
    counters,
    journal,
    customers,
    expiry,
    summary,
    dead,
    low,
    orders,
  ] = await Promise.allSettled([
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
    current
      ? apiJson<{ stockValue: string | null }>(
          "/inventory/summary?period=this_month",
          options,
        )
      : null,
    current && reports
      ? apiJson<{ items: unknown[] }>("/reports/dead-stock?days=90", options)
      : null,
    current
      ? apiJson<StockListResponse>(
          "/inventory/stock-by-product?ledgerOnly=1&status=low&take=2",
          options,
        )
      : null,
    includeDeliveries
      ? apiJson<PurchaseOrderListItem[]>("/purchasing/purchase-orders", options)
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
    stockValue:
      summary.status === "fulfilled"
        ? (summary.value?.stockValue ?? null)
        : null,
    dead:
      dead.status === "fulfilled" ? (dead.value?.items.length ?? null) : null,
    lowItems: low.status === "fulfilled" ? (low.value?.items ?? []) : [],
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

export function AllBranchesOverview() {
  return <ManagementOverview />;
}
export function ManagementOverview({ current = false }: { current?: boolean }) {
  const { branchId, user, setBranchId } = useAuth();
  const { permissionKeys } = usePermissions();
  const router = useRouter();
  const [rows, setRows] = useState<BranchSnapshot[]>([]);
  const [updated, setUpdated] = useState<Date | null>(null);
  const reports = permissionKeys.includes("reports.view");
  const [refresh, setRefresh] = useState(0);
  const [payables, setPayables] = useState<SupplierPayables | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [sort, setSort] = useState<"sales" | "target" | "visits" | "change">(
    "sales",
  );
  const [requestedPage, setRequestedPage] = useState(0);
  const [reverse, setReverse] = useState(false);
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
    !current &&
    permissionKeys.includes("reports.view") &&
    assigned.size > 0 &&
    [...assigned].every((id) =>
      user?.branchRoles.some(
        (entry) => entry.branchId === id && entry.role === "owner",
      ),
    ) &&
    user?.branchRoles.every((entry) => assigned.has(entry.branchId));
  const showDeliveries =
    !current &&
    !ownerReport &&
    permissionKeys.includes("purchasing.view") &&
    Boolean(user?.branchRoles.some(({ role }) => role === "manager"));
  const work = useDailyWork(branchId, String(refresh), "all", PAGE_SIZE, {
    scope: current ? undefined : "branches",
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
    void fetchTenantBranches()
      .then(async (branches) => {
        const visible = branches.filter(({ id }) =>
          current ? id === branchId : assigned.has(id),
        );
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
                  loadBranch(
                    branch,
                    abort.signal,
                    showDeliveries,
                    current,
                    reports,
                  ),
                ),
            )),
          );
        }
        if (!abort.signal.aborted) {
          setRows(result);
          setUpdated(new Date());
        }
      })
      .catch(() => {
        if (!abort.signal.aborted) setFailed(true);
      })
      .finally(() => {
        if (!abort.signal.aborted) setLoading(false);
      });
    return () => abort.abort();
  }, [
    assigned,
    ownerReport,
    showDeliveries,
    refresh,
    current,
    branchId,
    reports,
  ]);

  const [series, setSeries] = useState<DailySales[]>([]);
  const dialog = useRef<HTMLDialogElement>(null);
  const [detail, setDetail] = useState("");
  const legacyKey = `overview:v1:${user?.tenantId}:${user?.id}:${current ? "branch" : "all"}`;
  const owner = user?.branchRoles.some(
    (r) => r.role === "owner" && (!current || r.branchId === branchId),
  );
  const key = `overview:v2:${user?.tenantId}:${user?.id}:${owner ? "owner" : "manager"}:${current ? "branch" : "all"}`;
  const [layout, setLayout] = useState(() => defaults(current));
  useEffect(() => {
    try {
      setLayout(
        normalise(
          JSON.parse(
            localStorage.getItem(key) ??
              localStorage.getItem(legacyKey) ??
              "null",
          ),
          current,
        ),
      );
    } catch {
      setLayout(defaults(current));
    }
  }, [key, legacyKey, current]);
  function save(next: OverviewLayout) {
    localStorage.setItem(key, JSON.stringify(next));
    setLayout(next);
    dialog.current?.close();
  }
  const first = rows[0];
  const sum = (get: (r: BranchSnapshot) => number | null | undefined) =>
    rows.length && rows.every((r) => get(r) != null)
      ? rows.reduce((a, r) => a + get(r)!, 0)
      : null;
  const sales = sum((r) => r.sales?.sales),
    previous = sum((r) => r.sales?.previousSales),
    completed = sum((r) => r.sales?.completed),
    priorCount = sum((r) => r.sales?.previousCompleted);
  const visits = sum((r) => r.customers?.total),
    priorVisits = sum(
      (r) => r.customers?.yesterdayToNow ?? r.customers?.yesterdayTotal,
    );
  const avg = completed && sales != null ? sales / completed : null;
  const priorAvg =
    priorCount && previous != null ? previous / priorCount : null;
  const targets = rows.filter((r) => target(r) != null);
  const met = targets.filter((r) => target(r)! >= 100).length;
  const counters = rows.flatMap((r) => r.counters ?? []);
  const pending = unsyncedSalesTotal(counters);
  const warnings = counters.filter((c) =>
    COUNTER_HEALTH_WARN.has(c.health),
  ).length;
  const workUrl = current
    ? "/dashboard?work=branch"
    : "/dashboard?work=branches";
  const columns = {
    sales: "Sales (LKR)",
    change: "vs yesterday",
    target: "Daily target",
    visits: "Visits",
  };
  function rank(r: BranchSnapshot) {
    return {
      sales: r.sales?.sales,
      change: delta(r.sales?.sales, r.sales?.previousSales),
      target: target(r),
      visits: r.customers?.total,
    }[sort];
  }
  const ranked = [...rows].sort((a, b) => {
    const x = rank(a),
      y = rank(b);
    return x == null
      ? Number(y != null)
      : y == null
        ? -1
        : (reverse ? x - y : y - x) || a.name.localeCompare(b.name);
  });
  const top = [...rows].sort(
    (a, b) => (b.sales?.sales ?? 0) - (a.sales?.sales ?? 0),
  )[0];
  const pageCount = Math.ceil(rows.length / PAGE_SIZE),
    page = Math.min(requestedPage, Math.max(0, pageCount - 1)),
    start = page * PAGE_SIZE;
  function open(id: string, href = "/dashboard") {
    if (id !== branchId) setBranchId(id);
    router.push(href);
  }
  function show(name: string) {
    setDetail(name);
    dialog.current?.showModal();
  }
  const stock = [
    {
      label: "Out of stock",
      get: (r: BranchSnapshot) => r.stock?.out,
      href: "/inventory?view=out",
      icon: IconBox,
      action: "Find stock",
    },
    {
      label: "Low stock",
      get: (r: BranchSnapshot) => r.stock?.low,
      href: "/inventory?view=low",
      icon: IconPackage,
      action: "Review order",
    },
    {
      label: "Expiring in 30 days",
      get: (r: BranchSnapshot) => r.nearExpiry,
      href: "/inventory/batches?nearExpiryDays=30",
      icon: IconCalendar,
      action: "View batches",
    },
    ...(current && reports
      ? [
          {
            label: "Dead stock",
            get: (r: BranchSnapshot) => r.dead,
            href: "/reports?category=inventory&report=stock-health&scope=branch",
            icon: IconBox,
            action: "Review",
          },
        ]
      : []),
  ];
  const selected = stock.find((s) => s.label === detail);
  const actions: ReactNode[] = [];
  const worst = rows
    .map((r) => ({ r, pct: delta(r.sales?.sales, r.sales?.previousSales) }))
    .filter((x) => x.pct != null && x.pct <= -20)
    .sort((a, b) => a.pct! - b.pct!)[0];
  const urgentCount = work.data?.items.filter((i) => i.overdue).length ?? 0;
  if (!current && worst && !urgentCount)
    actions.push(
      <Action
        key="drop"
        icon={<IconActivity />}
        title={worst.r.name + " sales down " + percent(-worst.pct!)}
        note={
          target(worst.r) == null
            ? "Compared with yesterday"
            : percent(target(worst.r)) + " of daily target"
        }
        onClick={() => open(worst.r.id)}
        label="Investigate"
        danger
      />,
    );
  if (work.error)
    actions.push(
      <Action
        key="retry"
        icon={<IconInfo />}
        title="Priorities unavailable"
        note="Check daily work"
        onClick={work.reload}
        label="Retry"
        danger
      />,
    );
  else
    for (const item of work.data?.items ?? []) {
      const href = dashboardHref(item.href);
      const id = item.branchId ?? branchId;
      const task = (
        <Action
          key={id + ":" + item.id}
          icon={
            item.category === "inventory" ? (
              <IconBox />
            ) : item.category === "purchasing" ? (
              <IconReceipt />
            ) : item.category === "transfers" ? (
              <IconTruck />
            ) : (
              <IconClipboardList />
            )
          }
          title={item.title}
          note={[
            item.overdue ? "Overdue" : "Due today",
            current ? null : item.branchName,
            item.detail,
          ]
            .filter(Boolean)
            .join(" · ")}
          danger={item.overdue}
          label={href && !item.blocked ? item.action : "View request"}
          onClick={() => (href && id ? open(id, href) : router.push(workUrl))}
        />
      );
      actions.push(task);
    }
  for (const i of current ? [0, 1, 2] : [1, 0, 2]) {
    const s = stock[i],
      n = sum(s.get),
      Icon = s.icon;
    if (!n) continue;
    const titles = [
      n === 1 ? "product out of stock" : "products out of stock",
      n === 1 ? "product below reorder level" : "products below reorder level",
      n === 1
        ? "batch expires within 30 days"
        : "batches expire within 30 days",
    ];
    const notes = [
      "Check availability at other branches",
      first?.lowItems
        .map((x) => x.product.name + " · " + x.availableQty + " left")
        .join(", ") || "Review replenishment",
      "Review remaining units",
    ];
    actions.push(
      <Action
        key={s.label}
        icon={<Icon />}
        title={n + " " + titles[i]}
        note={
          current
            ? notes[i]
            : "Across " +
              rows.filter((r) => s.get(r)).length +
              " affected branches"
        }
        label={current ? s.action : "Review"}
        danger={i === 0}
        onClick={() => (current ? router.push(s.href) : show(s.label))}
      />,
    );
  }
  const due = sum((r) => r.deliveries?.due),
    overdue = sum((r) => r.deliveries?.overdue);
  const change = delta(sales, previous);
  const performance = current ? (
    <section>
      <Heading icon={<IconActivity />} title="Sales insights">
        {reports && (
          <Link href="/reports?category=sales&report=sales-summary&scope=branch">
            Sales report
          </Link>
        )}
      </Heading>
      {sales == null || previous == null ? (
        <p>Sales unavailable</p>
      ) : (
        <>
          <strong className={css.headline}>
            {change != null && change !== 0 && (
              <span aria-hidden className={change < 0 ? css.bad : css.good}>
                <svg
                  width="21"
                  height="21"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path
                    transform={
                      change < 0 ? "translate(0 24) scale(1 -1)" : undefined
                    }
                    d="M2 18L9 11L13 15L22 6M15 6H22V13"
                  />
                </svg>
              </span>
            )}
            {change == null
              ? "No sales yesterday at this time"
              : change === 0
                ? "Sales unchanged"
                : `Sales ${change < 0 ? "fell" : "rose"} ${percent(Math.abs(change))} vs yesterday`}
          </strong>
          {[previous, sales].map((n, i) => (
            <div
              key={i}
              className={css.bar}
              data-period={i ? "today" : "yesterday"}
            >
              {i ? "Today" : "Yesterday"}
              <Meter
                value={
                  (100 * Math.abs(n)) /
                  Math.max(1, Math.abs(sales), Math.abs(previous))
                }
              />
              <b>{money(n)}</b>
            </div>
          ))}
          <aside>
            <IconInfo size={16} />
            {visits != null && priorVisits != null
              ? `Visits went from ${priorVisits} to ${visits}. `
              : ""}
            Compared at the same time yesterday.
          </aside>
        </>
      )}
    </section>
  ) : (
    <section>
      <Heading icon={<IconBarChart />} title="Branch performance">
        {reports && (
          <Link href="/reports?category=sales&report=branch-sales">
            Compare branches
          </Link>
        )}
      </Heading>
      <div className={css.table}>
        <table>
          <thead>
            <tr>
              <th>Branch</th>
              {(Object.keys(columns) as (keyof typeof columns)[]).map((k) => (
                <th
                  key={k}
                  aria-sort={
                    sort !== k ? "none" : reverse ? "ascending" : "descending"
                  }
                >
                  <button
                    onClick={() => {
                      setSort(k);
                      setReverse(sort === k && !reverse);
                      setRequestedPage(0);
                    }}
                  >
                    {columns[k]}
                    {sort === k ? (reverse ? " ↑" : " ↓") : ""}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ranked.slice(start, start + PAGE_SIZE).map((r) => (
              <tr key={r.id}>
                <td>
                  <button onClick={() => open(r.id)}>{r.name}</button>
                </td>
                <td>{num(r.sales?.sales)}</td>
                <td>
                  <Change
                    value={delta(r.sales?.sales, r.sales?.previousSales)}
                  />
                </td>
                <td>
                  <div className={css.inline}>
                    {percent(target(r))}
                    {target(r) != null && <Meter value={target(r)!} />}
                  </div>
                </td>
                <td>{num(r.customers?.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pageCount > 1 ? (
        <PaginationControls
          page={page}
          pageCount={pageCount}
          onPrev={() => setRequestedPage(page - 1)}
          onNext={() => setRequestedPage(page + 1)}
          rangeLabel={`${start + 1}–${Math.min(start + PAGE_SIZE, rows.length)} of ${rows.length} branches`}
        />
      ) : top && sales != null && sales > 0 ? (
        <aside>
          <IconInfo size={16} />
          {top.name} accounts for {percent((100 * top.sales!.sales) / sales)} of
          sales today.
        </aside>
      ) : (
        <aside>Sales compared at the same time yesterday.</aside>
      )}
    </section>
  );
  const priorities = (
    <section>
      <Heading title="Today’s priorities" icon={<IconClipboardList />}>
        <Link href={workUrl}>
          Daily work{work.data?.total ? " · " + work.data.total : ""}
        </Link>
      </Heading>
      {actions.slice(0, 3)}
      {!actions.length && (
        <p>
          {loading || work.loading
            ? "Loading priorities…"
            : rows.some((r) => !r.stock || r.nearExpiry == null)
              ? "Inventory data incomplete"
              : "No urgent items. Open Daily work for upcoming tasks."}
        </p>
      )}
    </section>
  );
  const allowed = available(current).filter((id) => {
    if (id === "profit" || id === "payments") return reports;
    if (id === "supplierDue")
      return (
        reports &&
        assigned.size > 0 &&
        [...assigned].every((id) =>
          user?.branchRoles.some(
            (r) => r.role === "owner" && r.branchId === id,
          ),
        ) &&
        permissionKeys.includes("suppliers.view") &&
        permissionKeys.includes("analytics.view")
      );
    if (id === "redistribution")
      return (
        assigned.size > 1 &&
        permissionKeys.includes("inventory.view") &&
        permissionKeys.includes("inventory.view_other_branches_availability") &&
        permissionKeys.includes("transfers.manage")
      );
    return true;
  });
  const visible = {
    ...layout,
    order: layout.order.filter((id) => allowed.includes(id)),
  };
  const widgets: Partial<Record<WidgetId, ReactNode>> = {
    [current ? "insights" : "performance"]: performance,
    priorities,
    approvals: (
      <PendingApprovals
        current={current}
        branchId={branchId}
        refresh={refresh}
        open={open}
      />
    ),
    connectivity: <Connectivity rows={rows} open={open} loading={loading} />,
    trend: (
      <section key="trend">
        {first && (
          <SalesTrendCard
            overview
            onOverviewSeries={setSeries}
            branches={current ? undefined : rows}
            analyticsBranchId={current ? branchId : null}
            refresh={refresh}
            fallback={[]}
          />
        )}
      </section>
    ),
    inventory: (
      <section key="stock">
        <Heading title="Inventory health" icon={<IconPackage />} />
        {current && first?.stockValue != null && (
          <aside>
            Stock value <strong>{money(Number(first.stockValue))}</strong>
          </aside>
        )}
        {stock.map(({ label, get, href, icon: Icon }, i) => (
          <button
            className={css.row}
            key={label}
            onClick={() => (current ? router.push(href) : show(label))}
          >
            <Icon size={16} />
            {label}
            <b
              className={
                sum(get) && i < 3 ? (i === 0 ? css.bad : css.warn) : ""
              }
            >
              {num(sum(get))}
            </b>
            <IconChevronRight size={15} />
          </button>
        ))}
        {!visible.order.includes("supplierDue") &&
          payables &&
          payables.payablesOutstanding > 0 && (
            <button
              className={css.row}
              onClick={() => router.push("/suppliers")}
            >
              <span>
                Outstanding payables · {payables.payablesSupplierCount}{" "}
                suppliers company-wide
              </span>
              <b>{money(payables.payablesOutstanding)}</b>
            </button>
          )}
        {showDeliveries && due != null && (
          <button className={css.row} onClick={() => show("Deliveries")}>
            <span>{due} due today</span>
            <b>{overdue} overdue deliveries</b>
          </button>
        )}
      </section>
    ),
  };
  for (const widget of [
    "profit",
    "payments",
    "supplierDue",
    "redistribution",
  ] as const) {
    if (branchId && visible.order.includes(widget))
      widgets[widget] = (
        <InsightWidget
          ownerReport={Boolean(ownerReport)}
          widget={widget}
          current={current}
          branchId={branchId}
          refresh={refresh}
          onRequested={() => setRefresh((n) => n + 1)}
        />
      );
  }
  const groups = pack(visible);
  const showStrip = layout.footer && !layout.order.includes("connectivity");
  return (
    <div
      className={groups.length > 2 ? css.board + " " + css.extended : css.board}
      style={
        {
          "--rows": [
            "auto",
            "auto",
            ...groups.map(() => "minmax(0,1fr)"),
            showStrip ? "auto" : "",
          ].join(" "),
        } as React.CSSProperties
      }
    >
      <header>
        <div>
          <h1>
            {current
              ? (first?.name ?? "Branch") + " overview"
              : "All branches overview"}
            {!current && rows.length > 0 && (
              <small>
                {" "}
                · {rows.length} {ownerReport ? "accessible" : "assigned"}{" "}
                branches
              </small>
            )}
          </h1>
          <p>
            {failed
              ? "Couldn’t refresh branches"
              : loading
                ? "Refreshing…"
                : !first
                  ? "No accessible branches"
                  : updated?.toLocaleDateString(DISPLAY_LOCALE, {
                      weekday: "long",
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    }) +
                    " · Updated " +
                    updated?.toLocaleTimeString(DISPLAY_LOCALE, {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
            {first && sales == null ? " · Sales incomplete" : ""}
          </p>
        </div>
        <button
          onClick={() => {
            setRefresh((x) => x + 1);
            setSeries([]);
          }}
          disabled={loading}
        >
          <IconRefresh size={15} /> Refresh
        </button>
        <button onClick={() => show("Customise")}>
          <IconFilter size={15} /> Customise
        </button>
      </header>
      <div className={css.metrics}>
        <Metric
          series={series.map((p) => p.value)}
          title="Net sales today"
          icon={<IconReceipt />}
          value={money(sales)}
          change={delta(sales, previous)}
        />
        <Metric
          series={series.map((p) => p.visits ?? 0)}
          title="Visits"
          icon={<IconUsers />}
          value={num(visits)}
          change={delta(visits, priorVisits)}
        />
        <Metric
          series={series.map((p) => (p.completed ? p.value / p.completed : 0))}
          title="Average sale"
          icon={<IconBanknote />}
          value={money(avg)}
          change={current ? undefined : delta(avg, priorAvg)}
          note={num(completed) + " completed sales"}
        />
        <Metric
          title={current ? "Daily target" : "Branches at target"}
          icon={<IconTarget />}
          value={
            current
              ? percent(target(first))
              : targets.length
                ? met + " / " + targets.length
                : "—"
          }
          note={
            current
              ? !first?.sales
                ? "Target unavailable"
                : first.sales.dailyTarget
                  ? money(first.sales.dailyTarget) + " target"
                  : "No target set"
              : targets.length + " of " + rows.length + " reporting targets"
          }
          progress={
            current
              ? target(first)
              : targets.length
                ? (100 * met) / targets.length
                : null
          }
        />
      </div>
      {groups.map((group, i) => (
        <div key={i} className={css.pair}>
          {group.map((k) => (
            <div key={k}>{widgets[k]}</div>
          ))}
        </div>
      ))}
      {showStrip && (
        <footer>
          <IconInfo size={16} />
          {!first || rows.some((r) => !r.counters)
            ? "Counter status unavailable"
            : counters.length
              ? `${counters.length} counters · ${warnings} need attention`
              : "No counters configured"}
          {pending?.count ? " · " + pending.count + " unsynced sales" : ""}
          <Link href="/settings/counters">
            {counters.length ? "Manage counters" : "Set up counters"}
          </Link>
        </footer>
      )}
      <dialog ref={dialog} aria-label={detail} onClose={() => setDetail("")}>
        <Heading title={detail} icon={<IconFilter />}>
          <button aria-label="Close" onClick={() => dialog.current?.close()}>
            <IconX size={16} />
          </button>
        </Heading>
        {detail === "Customise" ? (
          <>
            <OverviewEditor
              current={current}
              initial={visible}
              allowed={allowed}
              onSave={save}
              onClose={() => dialog.current?.close()}
            />
            {current && (
              <Link href="/dashboard?layout=widgets">
                More widgets &amp; saved layout
              </Link>
            )}
          </>
        ) : (
          rows.map((r) => (
            <button
              className={css.row}
              key={r.id}
              onClick={() => open(r.id, selected?.href ?? "/purchasing")}
            >
              {r.name}
              <b>
                {selected
                  ? num(selected.get(r))
                  : num(r.deliveries?.due) +
                    " due · " +
                    num(r.deliveries?.overdue) +
                    " overdue"}
              </b>
              <IconChevronRight size={16} />
            </button>
          ))
        )}
      </dialog>
    </div>
  );
}
function num(n?: number | null) {
  return n == null
    ? "—"
    : n.toLocaleString(DISPLAY_LOCALE, { maximumFractionDigits: 0 });
}
function money(n?: number | null) {
  return n == null ? "—" : "LKR " + num(n);
}
function delta(n?: number | null, p?: number | null) {
  return n == null || !p ? null : (100 * (n - p)) / Math.abs(p);
}
function percent(n?: number | null) {
  return n == null ? "—" : Number(n.toFixed(1)) + "%";
}
function target(r?: BranchSnapshot) {
  return r?.sales?.dailyTarget
    ? (100 * r.sales.sales) / r.sales.dailyTarget
    : null;
}
function Change({ value }: { value: number | null }) {
  return (
    <span
      className={value == null || !value ? "" : value < 0 ? css.bad : css.good}
    >
      {value && value > 0 ? "+" : ""}
      {percent(value)}
    </span>
  );
}
function Meter({ value }: { value: number }) {
  return (
    <span className={css.track}>
      <i style={{ width: Math.min(100, Math.max(value, 0)) + "%" }} />
    </span>
  );
}
function Metric({
  title,
  icon,
  value,
  change,
  note,
  progress,
  series,
}: {
  series?: number[];
  title: string;
  icon: ReactNode;
  value: string;
  change?: number | null;
  note?: string;
  progress?: number | null;
}) {
  return (
    <article>
      <i>{icon}</i>
      <div>
        {title}
        <strong>{value}</strong>
        {series && <Spark values={series} />}
        {progress != null && <Meter value={progress} />}
        <p>
          {change != null ? (
            <>
              <Change value={change} /> vs yesterday
            </>
          ) : (
            (note ?? "No comparison")
          )}
        </p>
      </div>
    </article>
  );
}
function Heading({
  title,
  icon,
  children,
}: {
  title: string;
  icon: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header>
      <i>{icon}</i>
      <h2>{title}</h2>
      {children}
    </header>
  );
}
function Action({
  title,
  note,
  icon,
  label,
  onClick,
  danger,
}: {
  title: string;
  note: string;
  icon: ReactNode;
  label: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <div className={css.task}>
      <i className={danger ? css.bad : css.warn}>{icon}</i>
      <div title={title + " · " + note}>
        <strong>{title}</strong>
        <p>{note}</p>
      </div>
      <button onClick={onClick}>
        {label}
        <IconChevronRight size={14} />
      </button>
    </div>
  );
}

function Spark({ values }: { values: number[] }) {
  const min = Math.min(...values),
    span = Math.max(...values) - min;
  if (!span || values.length < 2) return null;
  const points = values
    .map((v, i) =>
      [(64 * i) / (values.length - 1), 24 - ((v - min) / span) * 21].join(","),
    )
    .join(" ");
  return (
    <svg className={css.spark} aria-hidden viewBox="0 0 64 28">
      <polygon
        fill="currentColor"
        opacity=".09"
        points={"0,28 " + points + " 64,28"}
      />
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}
