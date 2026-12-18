"use client";

import { PerformanceFigures } from "./performance-figures";
import { FinancialSnapshot } from "./financial-snapshot";
import { SupplierPaymentsDueWidget } from "../widgets/supplier-payments-due";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Fragment, useState, type ReactNode } from "react";
import {
  IconBanknote,
  IconClock,
  IconPackage,
  IconReceipt,
  IconRotateCcw,
  IconUsers,
} from "@/components/icons";
import { usePermissions } from "@/lib/permissions";
import { DISPLAY_LOCALE } from "@pharmaceylon/shared";
import { formatMoney } from "@/app/(app)/inventory/utils";
import { DayChange, Figure } from "./dashboard-figure";
import { PaginationControls } from "./pagination-controls";
import { DashboardWidgetLink } from "./dashboard-panel";
import type { DashboardRole } from "../lib/dashboard-role";
import type { DashboardData } from "../hooks/use-dashboard-data";
import { useCustomerBreakdown } from "../hooks/use-customer-breakdown";
import { useDailyWork } from "../hooks/use-daily-work";
import { useDailyWorkOverview } from "../hooks/use-daily-work-overview";
import {
  isDashboardServerUnreachable,
  isMetricUnavailable,
} from "../lib/dashboard-connectivity";
import { dashboardHref } from "../lib/pos-links";
import { workLateness } from "../lib/work-groups";
import { DashboardCanvas } from "./dashboard-canvas";
import type { WidgetDef } from "../widgets/types";
import type { UseDashboardLayoutResult } from "../hooks/use-dashboard-layout";
import { DailyWorkQueue } from "./daily-work-queue";
import { SalesTrendCard } from "./sales-trend-card";
import { SignalsStrip, type Signal } from "./signals-strip";
import { TodaysPriorities } from "./todays-priorities";
import {
  CustomiseBanner,
  FigureSlots,
  LayoutNote,
  SignalToggles,
} from "./customise-controls";
import { resolveFigures } from "../lib/dashboard-preferences";
import { useCounterStatus } from "../hooks/use-counter-status";
import { COUNTER_HEALTH_WARN, counterStatusRows } from "../lib/counter-status";
import css from "./branch-overview.module.css";

type Props = {
  role: "owner" | "manager";
  data: DashboardData;
  refreshKey: string | null;
  counterLive: boolean;
  catalog?: WidgetDef[];
  layout?: UseDashboardLayoutResult;
};

const TABS = [
  ["due", "Due now"],
  ["approvals", "Needs my decision"],
  ["all", "All open"],
] as const;
type Tab = (typeof TABS)[number][0];

/** The Current branch view's key figures until someone picks others in Customise. */
export const DEFAULT_BRANCH_FIGURES = [
  "net-sales",
  "visits",
  "average-sale",
  "daily-target",
];

/** Signals the Current branch view hides until someone turns them on in Customise. Counter status
 * already has its own card here, so the Counters signal starts off (redesign, Dec 2026). */
export const DEFAULT_BRANCH_HIDDEN_SIGNALS = ["counters"];

/** Today's priorities shows five rows a page in its wide card (redesign, Dec 2026). */
export const PRIORITIES_PAGE_SIZE = 5;

function BranchOverview({ role, data, refreshKey, catalog, layout }: Props) {
  const { permissionKeys } = usePermissions();
  const canManage = permissionKeys.includes("tenant.management");
  const canViewCustomers = permissionKeys.includes("analytics.view_footfall");
  const customer = useCustomerBreakdown(
    canViewCustomers ? data.branchId : null,
  );
  const [series, setSeries] = useState<import("./sales-trend-card").DailySales[]>([]);
  const [tab, setTab] = useState<Tab>("due");
  const work = useDailyWork(data.branchId, refreshKey, "all", PRIORITIES_PAGE_SIZE, {
    deadline: tab === "due" ? "due" : undefined,
  });
  const selectTab = (key: Tab) => {
    if (key === tab) return;
    setTab(key);
    work.selectFilter(key === "approvals" ? "approvals" : "all");
  };
  const response = work.data;
  const failed = isDashboardServerUnreachable(data);
  const missing = (sections: string[]) =>
    isMetricUnavailable(data.failedSections, failed, sections);
  const workReady = response && !work.error && !failed;
  const overdue = response?.counts.overdue ?? 0;
  const dueToday = response?.dueToday ?? 0;
  const dueCount = overdue + dueToday;
  const countByTab = {
    due: dueCount,
    approvals: response?.counts.approvals,
    all: response?.counts.all,
  };
  const salesReady = data.salesMetrics && !missing(["Sales metrics"]);
  const salesDay = data.salesMetrics
    ? new Intl.DateTimeFormat("en-CA", {
        timeZone: data.salesMetrics.timezone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date())
    : null;
  const financial = missing(["Financial Snapshot"]) ? null : data.financial;

  const customerMix =
    canViewCustomers && !failed ? customer.data?.activity : null;
  const overdueOrders =
    !data.canViewPurchasing || missing(["Purchase orders"])
      ? null
      : data.overduePos;
  const inventory = data.inventory;
  const hiddenSignals = layout?.preferences?.saved
    ? layout.preferences.hiddenSignals
    : DEFAULT_BRANCH_HIDDEN_SIGNALS;
  const counterLoad = useCounterStatus(
    data,
    Boolean(layout?.isEditing) || !hiddenSignals.includes("counters"),
  );
  const counterRows =
    counterLoad?.counters && !failed
      ? counterStatusRows(counterLoad.counters, counterLoad.journals)
      : null;
  const counterSignals: Signal[] = canManage
    ? [
        {
          key: "counters",
          label: "Counters",
          value: counterRows
            ? counterRows.filter((row) => COUNTER_HEALTH_WARN.has(row.health))
                .length
            : null,
          detail: `Need a look · ${counterRows?.length ?? 0} in all`,
          href: "/settings/counters",
          tone: "warn",
        },
      ]
    : [];
  const signals: Signal[] = [
    {
      key: "out",
      label: "Out of stock",
      value: inventory?.outOfStock ?? null,
      detail: inventory?.outOfStock === 1 ? "product" : "products",
      href: "/inventory?view=out",
      tone: "danger",
    },
    {
      key: "low",
      label: "Low stock",
      value: inventory?.lowStock ?? null,
      detail: "below reorder level",
      href: "/inventory?view=low",
      tone: "warn",
    },
    {
      key: "expiring",
      label: "Expiring in 30 days",
      value: data.failedSections.has("Expiry batches")
        ? null
        : (data.nearExpiryReviewCount ?? data.nearExpiryCount ?? null),
      detail: "batches with stock",
      href: "/inventory/batches?nearExpiryDays=30",
      tone: "warn",
    },
    {
      key: "overdue",
      label: "Overdue deliveries",
      value: overdueOrders,
      detail: overdueOrders === 1 ? "purchase order" : "purchase orders",
      href: "/dashboard?work=branch&filter=overdue_deliveries",
      tone: "danger",
    },
    ...counterSignals,
  ];

  const figureOptions: Array<{ id: string; label: string; render: () => ReactNode }> = [
    { id: "net-sales", label: "Net sales today", render: () => (
      <Figure
        title="Net sales today" trend={series.map(point => point.value)}
        value={salesReady ? formatMoney(data.netSalesToday?.sales ?? data.todaySalesTotal) : "—"}
        detail={
          salesReady ? (
            <>
              <div>{data.netSalesToday?.completed ?? data.todaySalesCount} completed sales</div>
              <DayChange
                today={data.netSalesToday?.sales ?? data.todaySalesTotal}
                yesterday={data.netSalesToday?.previousSales ?? data.yesterdaySalesTotal}
                title={data.netSalesToday ? "Compares sales as of the same local time yesterday" : undefined}
              />
            </>
          ) : (
            "Sales figures unavailable"
          )
        }
        icon={<IconReceipt size={16} />}
        href={salesReady && salesDay ? `/sales?date=${salesDay}` : undefined}
      />
    ) },
    { id: "visits", label: "Visits", render: () => (
      <Figure
        title="Visits" trend={customerMix ? series.map(point => point.visits) : undefined}
        value={customerMix?.total.toLocaleString(DISPLAY_LOCALE) ?? "—"}
        detail={
          customerMix ? (
            <>
              <div title="Registered customers count once per day. Each walk-in sale counts as one visit.">
                {customerMix.newCustomers} new ·{" "}
                {customerMix.returningCustomers} returning ·{" "}
                {customerMix.walkIn} walk-in
              </div>
              <DayChange
                today={customerMix.total}
                yesterday={customerMix.yesterdayToNow ?? customerMix.yesterdayTotal}
              />
            </>
          ) : canViewCustomers && customer.loading && !failed ? (
            "Loading customer activity…"
          ) : (
            "Customer activity unavailable"
          )
        }
        icon={<IconUsers size={16} />}
      />
    ) },
    { id: "average-sale", label: "Average sale", render: () => <PerformanceFigures only="average" trend={series.map(point => point.completed ? point.value / point.completed : undefined)} records={data.netSalesToday ? [data.netSalesToday] : salesReady ? [{ sales: data.todaySalesTotal, completed: data.todaySalesCount }] : []} /> },
    { id: "daily-target", label: "Daily target", render: () => <PerformanceFigures only="target" trend={series.map(point => point.completed ? point.value / point.completed : undefined)} records={data.netSalesToday ? [data.netSalesToday] : salesReady ? [{ sales: data.todaySalesTotal, completed: data.todaySalesCount }] : []} /> },
    {
      id: "stock-value",
      label: "Stock value",
      render: () => (
        <Figure
          title="Stock value"
          icon={<IconPackage size={16} />}
          value={data.inventory?.stockValue == null ? "—" : formatMoney(data.inventory.stockValue)}
          detail="Stock on hand at this branch"
          href="/inventory"
        />
      ),
    },
    {
      id: "returns",
      label: "Returns today",
      render: () => (
        <Figure
          title="Returns today"
          icon={<IconRotateCcw size={16} />}
          value={salesReady ? formatMoney(data.returnsTodayTotal) : "—"}
          detail={
            salesReady
              ? `${data.returnsTodayCount} ${data.returnsTodayCount === 1 ? "return" : "returns"}`
              : "Sales figures unavailable"
          }
        />
      ),
    },
    {
      id: "held-sales",
      label: "Held sales",
      render: () => (
        <Figure
          title="Held sales"
          icon={<IconClock size={16} />}
          value={salesReady ? (data.holdCount ?? 0).toLocaleString(DISPLAY_LOCALE) : "—"}
          detail={salesReady ? `${formatMoney(data.holdValue)} waiting at the counter` : "Sales figures unavailable"}
        />
      ),
    },
    ...(data.canViewReports
      ? [
          {
            id: "owed-by-customers",
            label: "Owed by customers",
            render: () => (
              <Figure
                title="Owed by customers"
                icon={<IconUsers size={16} />}
                value={financial ? formatMoney(financial.receivablesOutstanding) : "—"}
                detail={
                  financial
                    ? `${financial.receivablesCustomerCount} ${financial.receivablesCustomerCount === 1 ? "customer" : "customers"} on credit`
                    : "Unavailable"
                }
              />
            ),
          },
          {
            id: "gross-margin",
            label: "Gross margin",
            render: () => (
              <Figure
                title="Gross margin"
                icon={<IconBanknote size={16} />}
                value={
                  data.marginPct == null || missing(["Product margins"])
                    ? "—"
                    : `${data.marginPct.toLocaleString(DISPLAY_LOCALE, { maximumFractionDigits: 1 })}%`
                }
                detail="Last 30 days"
              />
            ),
          },
        ]
      : []),
  ];
  const figureIds = resolveFigures(
    layout?.preferences?.figures ?? null,
    DEFAULT_BRANCH_FIGURES,
    figureOptions.map(({ id }) => id),
  );
  const editing = Boolean(layout?.isEditing && layout.preferences);
  const figures = editing && layout ? (
    <FigureSlots
      options={figureOptions}
      value={figureIds}
      onChange={(next) =>
        layout.updatePreferences({ ...layout.preferences, figures: next })
      }
    />
  ) : (
    <section className={css.figures} aria-label="Branch key figures">
      {figureIds.map((id) => (
        <Fragment key={id}>
          {figureOptions.find((option) => option.id === id)!.render()}
        </Fragment>
      ))}
    </section>
  );
  const strip = editing && layout ? (
    <SignalToggles
      signals={signals}
      hidden={hiddenSignals}
      onChange={(next) =>
        layout.updatePreferences({ ...layout.preferences, hiddenSignals: next })
      }
    />
  ) : (
    <SignalsStrip
      signals={signals.filter((signal) => !hiddenSignals.includes(signal.key))}
      label="Branch signals"
    />
  );
  const priorities = (
    <section
      className={css.panel}
      id="branch-priorities"
      aria-labelledby="branch-priorities-title"
    >
      <header className={css.header}>
        <div>
          <h2 id="branch-priorities-title">Today’s priorities</h2>
          <p>
            {workReady
              ? `${overdue} overdue · ${response.counts.approvals ?? 0} waiting for your decision`
              : `Work that needs attention at ${data.branchName ?? "this branch"}`}
          </p>
        </div>
        <DashboardWidgetLink href="/dashboard?work=branch">
          Open Daily work
        </DashboardWidgetLink>
      </header>
      <div role="group" aria-label="Filter priorities" className={css.tabs}>
        {TABS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={tab === key}
            onClick={() => selectTab(key)}
          >
            {label}
            {workReady ? ` · ${countByTab[key] ?? 0}` : ""}
          </button>
        ))}
      </div>
      {work.error || failed ? (
        <div className={css.message} role="alert">
          Couldn’t load priorities.{" "}
          <button
            type="button"
            onClick={failed ? () => void data.reload() : work.reload}
          >
            Try again
          </button>
        </div>
      ) : !response && work.loading ? (
        <p className={css.message} role="status">
          Loading priorities…
        </p>
      ) : response?.items.length ? (
        <ul className={css.tasks}>
          {response.items.map((item) => {
            const timing = item.blocked
              ? { text: "Another approver needed", tone: "soon" }
              : workLateness(item, response.timezone, response.asOf);
            const href = dashboardHref(item.href);
            return (
              <li key={item.id}>
                <span className={css.taskIcon} aria-hidden>
                  <IconReceipt size={15} />
                </span>
                <div>
                  <strong>{item.title}</strong>
                  <div className={css.detail}>
                    {[item.reference, item.detail].filter(Boolean).join(" · ")}
                  </div>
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
                  <Link className={css.action} href={href}>
                    {item.action}
                  </Link>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className={css.message}>
          {tab === "due"
            ? "No overdue work or deadlines today."
            : "No work matches this view."}
        </p>
      )}
      {workReady && response.total <= response.pageSize ? (
        <footer className={css.footer}>
          Showing {response.items.length} of {response.total}{" "}
          {tab === "due" ? "due items" : "tasks"}
        </footer>
      ) : workReady ? (
        <div className={css.inlinePager}>
          <PaginationControls
            page={response.page - 1}
            pageCount={Math.ceil(response.total / response.pageSize)}
            onPrev={() => work.setPage(response.page - 1)}
            onNext={() => work.setPage(response.page + 1)}
            rangeLabel={`${(response.page - 1) * response.pageSize + 1}–${Math.min(response.page * response.pageSize, response.total)} of ${response.total} ${tab === "due" ? "due items" : "tasks"}`}
          />
        </div>
      ) : null}
    </section>
  );
  const salesTrend = (
    <SalesTrendCard
      onOverviewSeries={setSeries}
      analyticsBranchId={data.analyticsBranchId}
      fallback={data.salesTrend7d}
      compact
    />
  );
  const financialSnapshot = data.canViewReports ? (
    <FinancialSnapshot data={data} financial={financial} marginFailed={missing(["Product margins"])} />
  ) : null;

  if (!catalog || !layout)
    return (
      <>
        {figures}
        {strip}
        {priorities}
        {salesTrend}
        {financialSnapshot}
      </>
    );

  const hidden = new Set([
    ...(!canManage ? ["counter.status"] : []),
    ...(!data.canViewReports ? ["branch.financial", "owner.supplier-payments-due"] : []),
    ...(!data.canViewPurchasing ? ["branch.deliveries"] : []),
  ]);
  return (
    <>
      {editing ? (
        <CustomiseBanner view="Current branch" otherView={role === "owner" ? "All branches" : "My branches"} />
      ) : null}
      {figures}
      {strip}
      <DashboardCanvas
        catalog={catalog.filter((widget) => !hidden.has(widget.key))}
        layout={layout.layout}
        data={data}
        isEditing={layout.isEditing}
        loading={layout.loading}
        onLayoutChange={(next) =>
          layout.updateLayout([
            ...next,
            ...layout.layout.filter((widget) => hidden.has(widget.key)),
          ])
        }
        onRemoveWidget={layout.removeWidget}
        priorities={priorities}
        bodies={{
          "branch.sales-trend": salesTrend,
          "branch.financial": financialSnapshot,
        }}
      />
      {editing ? <LayoutNote /> : null}
    </>
  );
}

export function DashboardFixedGrid(props: Props) {
  const { overview, setOverviewMode } = useDailyWorkOverview();
  const params = useSearchParams();
  const branchWork = params.get("work") === "branch";
  const filter = params.get("filter");
  const initialFilter = filter === "overdue" || filter === "approvals" ? filter : undefined;
  if (overview || branchWork) {
    return (
      <>
        <div className={css.footer}>
          <Link
            href={overview ? "/dashboard?scope=branches" : "/dashboard"}
            className={css.back}
          >
            {overview
              ? `← ${props.role === "owner" ? "All branches" : "My branches"}`
              : "← Branch overview"}
          </Link>
        </div>
        {filter === "suppliers" && props.role === "owner" && props.data.canViewReports && (
          <SupplierPaymentsDueWidget data={props.data} />
        )}
        {overview ? (
          <DailyWorkQueue
            key={initialFilter ?? "standard"}
            initialFilter={initialFilter}
            role={props.role}
            branchId={props.data.branchId}
            refreshKey={props.refreshKey}
            overview
            onOverviewChange={setOverviewMode}
            embedded
          />
        ) : (
          <TodaysPriorities
            key={filter ?? "all"}
            overdueDeliveries={filter === "overdue_deliveries"}
            data={props.data}
            refreshKey={props.refreshKey}
            counterLive={props.counterLive}
            showManagerStockChips={props.role === "manager"}
            forceUnavailable={isDashboardServerUnreachable(props.data)}
          />
        )}
      </>
    );
  }
  return <BranchOverview key={props.data.branchId} {...props} />;
}

export function isV6DashboardRole(
  role: DashboardRole,
): role is "owner" | "manager" {
  return role === "owner" || role === "manager";
}
