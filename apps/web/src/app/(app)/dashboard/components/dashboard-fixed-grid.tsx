"use client";

import { PerformanceFigures } from "./performance-figures";
import { MoneyTodayCard } from "./money-today-card";
import { paymentMixShares } from "../widgets/owner-payment-mix";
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
import { DISPLAY_LOCALE, formatDisplayTime } from "@pharmaceylon/shared";
import { formatMoney } from "@/app/(app)/inventory/utils";
import { DayChange, Figure } from "./dashboard-figure";
import type { DashboardRole } from "../lib/dashboard-role";
import type { DashboardData } from "../hooks/use-dashboard-data";
import { useCustomerBreakdown } from "../hooks/use-customer-breakdown";
import { useDailyWorkOverview } from "../hooks/use-daily-work-overview";
import {
  isDashboardServerUnreachable,
  isMetricUnavailable,
} from "../lib/dashboard-connectivity";
import { DashboardCanvas } from "./dashboard-canvas";
import type { WidgetDef } from "../widgets/types";
import type { UseDashboardLayoutResult } from "../hooks/use-dashboard-layout";
import { DailyWorkQueue } from "./daily-work-queue";
import { SalesTrendCard } from "./sales-trend-card";
import { fillPx, useFillStepsContext } from "../hooks/use-fill-steps";
import { TodaysPriorities } from "./todays-priorities";
import {
  CustomiseBanner,
  FigureSlots,
  LayoutNote,
} from "./customise-controls";
import { PrioritiesPanel } from "./priorities-panel";
import { resolveFigures } from "../lib/dashboard-preferences";
import css from "./branch-overview.module.css";
import { priorityFilterFromLink } from "../lib/priority-filters";

type Props = {
  role: "owner" | "manager";
  data: DashboardData;
  refreshKey: string | null;
  counterLive: boolean;
  catalog?: WidgetDef[];
  layout?: UseDashboardLayoutResult;
};

/** The Current branch view's key figures until someone picks others in Customise. */
export const DEFAULT_BRANCH_FIGURES = [
  "net-sales",
  "visits",
  "average-sale",
  "daily-target",
];

export { PRIORITIES_PAGE_SIZE } from "./priorities-panel";

function BranchOverview({ role, data, refreshKey, catalog, layout }: Props) {
  const { permissionKeys } = usePermissions();
  const canManage = permissionKeys.includes("tenant.management");
  const canViewCustomers = permissionKeys.includes("analytics.view_footfall");
  const customer = useCustomerBreakdown(
    canViewCustomers ? data.branchId : null,
  );
  const [series, setSeries] = useState<import("./sales-trend-card").DailySales[]>([]);
  const failed = isDashboardServerUnreachable(data);
  const missing = (sections: string[]) =>
    isMetricUnavailable(data.failedSections, failed, sections);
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
                href="/customers?status=owes"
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
  // On a tall screen the default view fills the window instead of ending in empty page (Dec 20).
  const fillSteps = useFillStepsContext();
  const fill = layout?.isEditing ? 0 : fillSteps;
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
  const priorities = (
    <PrioritiesPanel
      branchId={data.branchId}
      refreshKey={refreshKey}
      openHref="/dashboard?work=branch"
      unavailable={failed}
      onRetryUnavailable={() => void data.reload()}
      extraRows={Math.max(0, fill)}
    />
  );
  const salesTrend = (
    <SalesTrendCard
      onOverviewSeries={setSeries}
      analyticsBranchId={data.analyticsBranchId}
      fallback={data.salesTrend7d}
      compact
      extraHeight={fillPx(fill)}
    />
  );
  const salesToday = data.netSalesToday;
  const financialSnapshot = data.canViewReports ? (
    <MoneyTodayCard
      titleId="branch-financial-title"
      scopeLabel={data.branchName || "This branch"}
      asOf={
        salesToday?.asOf
          ? `as of ${formatDisplayTime(salesToday.asOf, { timeZone: data.salesMetrics?.timezone })}`
          : null
      }
      sales={salesToday ? { today: salesToday.sales, yesterday: salesToday.previousSales } : null}
      margin={missing(["Product margins"]) ? null : data.marginToday}
      financial={financial}
      payShares={data.paymentMixIsPlaceholder ? [] : paymentMixShares(data.paymentMix ?? [])}
      payPeriod={data.paymentMixLabel ?? "Today"}
      reportsHref="/reports?category=profitability&report=gross-profit&scope=branch"
      canViewInvoices={
        permissionKeys.includes("purchasing.invoice") || permissionKeys.includes("suppliers.pay")
      }
      loading={data.loading}
    />
  ) : null;

  if (!catalog || !layout)
    return (
      <>
        {figures}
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
            initialFilter={priorityFilterFromLink(filter)}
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
