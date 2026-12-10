"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import {
  IconPackage,
  IconReceipt,
  IconTruck,
  IconUsers,
} from "@/components/icons";
import { usePermissions } from "@/lib/permissions";
import { DISPLAY_LOCALE } from "@pharmaceylon/shared";
import { formatMoney } from "@/app/(app)/inventory/utils";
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
import { dashboardHref, usePosHidden } from "../lib/pos-links";
import { workLateness } from "../lib/work-groups";
import { DashboardCanvas } from "./dashboard-canvas";
import type { WidgetDef } from "../widgets/types";
import type { UseDashboardLayoutResult } from "../hooks/use-dashboard-layout";
import { DailyWorkQueue } from "./daily-work-queue";
import { SalesTrendCard } from "./sales-trend-card";
import { TodaysPriorities } from "./todays-priorities";
import css from "./branch-overview.module.css";

type Props = {
  role: "owner" | "manager";
  data: DashboardData;
  refreshKey: string | null;
  counterLive: boolean;
  catalog?: WidgetDef[];
  layout?: UseDashboardLayoutResult;
};

function Figure({
  title,
  value,
  detail,
  icon,
  href,
}: {
  title: string;
  value: ReactNode;
  detail: ReactNode;
  icon: ReactNode;
  href?: string;
}) {
  const content = (
    <>
      <div className={css.figureHeader}>
        {title}
        <span aria-hidden className={css.icon}>
          {icon}
        </span>
      </div>
      <strong className={css.figureValue}>{value}</strong>
      <div className={css.detail}>{detail}</div>
    </>
  );
  return href ? (
    <Link href={href} className={css.figure}>
      {content}
    </Link>
  ) : (
    <div className={css.figure}>{content}</div>
  );
}

function DayChange({ today, yesterday }: { today: number; yesterday: number }) {
  if (!Number.isFinite(today) || !Number.isFinite(yesterday)) return null;
  if (yesterday === 0 && today !== 0) {
    return <span className={css.dayChange}>No activity yesterday</span>;
  }
  const change =
    yesterday === 0 ? 0 : (today - yesterday) / Math.abs(yesterday);
  const tone = change > 0 ? css.positive : change < 0 ? css.negative : "";
  const percent = new Intl.NumberFormat(DISPLAY_LOCALE, {
    style: "percent",
    signDisplay: "exceptZero",
    maximumFractionDigits: 1,
  }).format(change);

  return (
    <span className={`${css.dayChange} ${tone}`}>{percent} vs yesterday</span>
  );
}

const TABS = [
  ["due", "Due now"],
  ["approvals", "Needs my decision"],
  ["all", "All open"],
] as const;
type Tab = (typeof TABS)[number][0];

function BranchOverview({ role, data, refreshKey, catalog, layout }: Props) {
  const { permissionKeys } = usePermissions();
  const canManage = permissionKeys.includes("tenant.management");
  const canViewCustomers = permissionKeys.includes("analytics.view_footfall");
  const customer = useCustomerBreakdown(
    canViewCustomers ? data.branchId : null,
  );
  const posHidden = usePosHidden();
  const [tab, setTab] = useState<Tab>("due");
  const work = useDailyWork(data.branchId, refreshKey, "all", 4, {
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
  const lowStock = missing(["Inventory summary", "Stock metrics"])
    ? null
    : role === "owner"
      ? data.ownerLowStock
      : data.inventory?.lowStock;
  const overdueOrders =
    !data.canViewPurchasing || missing(["Purchase orders"])
      ? null
      : data.overduePos;
  const expiring = missing(["Inventory summary", "Expiry batches"])
    ? null
    : data.nearExpiryCount;
  const payables = role === "owner" && data.canViewReports ? financial : null;

  const figures = (
    <section className={css.figures} aria-label="Branch key figures">
      <Figure
        title="Sales today"
        value={salesReady ? formatMoney(data.todaySalesTotal) : "—"}
        detail={
          salesReady ? (
            <>
              <div>{data.todaySalesCount} completed sales</div>
              <DayChange
                today={data.todaySalesTotal}
                yesterday={data.yesterdaySalesTotal}
              />
            </>
          ) : (
            "Sales figures unavailable"
          )
        }
        icon={<IconReceipt size={16} />}
        href={salesReady && salesDay ? `/sales?date=${salesDay}` : undefined}
      />
      <Figure
        title="Customers today"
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
                yesterday={customerMix.yesterdayTotal}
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
      <Figure
        title="Stock"
        value={
          lowStock == null
            ? "—"
            : `${lowStock.toLocaleString(DISPLAY_LOCALE)} low stock`
        }
        detail={
          expiring == null
            ? "Expiry data unavailable"
            : `${expiring} near expiry (30 days)`
        }
        icon={<IconPackage size={16} />}
      />
      <Figure
        title="Suppliers"
        value={
          payables
            ? formatMoney(payables.payablesOutstanding)
            : overdueOrders == null
              ? "—"
              : overdueOrders
        }
        detail={
          <>
            {payables ? (
              <div>
                {payables.payablesSupplierCount}{" "}
                {payables.payablesSupplierCount === 1
                  ? "supplier"
                  : "suppliers"}{" "}
                owed company-wide
              </div>
            ) : null}
            {overdueOrders == null ? (
              <div>
                {payables
                  ? "Purchase orders unavailable"
                  : "Supplier figures unavailable"}
              </div>
            ) : (
              <div>
                {payables
                  ? `${overdueOrders} overdue POs at this branch`
                  : "Overdue POs at this branch"}
              </div>
            )}
          </>
        }
        icon={<IconTruck size={16} />}
      />
    </section>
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
          <p>Work that needs attention at {data.branchName ?? "this branch"}</p>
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
            const href = dashboardHref(item.href, posHidden);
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
      <footer className={css.footer}>
        <span>
          {workReady
            ? `Showing ${response.items.length} of ${response.total} ${tab === "due" ? "due " : ""}items`
            : ""}
        </span>
      </footer>
    </section>
  );
  const salesTrend = (
    <SalesTrendCard
      analyticsBranchId={data.analyticsBranchId}
      fallback={data.salesTrend7d}
      compact
    />
  );
  const financeRows = [
    {
      label: "Gross profit",
      hint: "Last 30 days",
      value: missing(["Product margins"])
        ? "Unavailable"
        : data.hasMarginData
          ? formatMoney(data.ownerGrossProfit30d)
          : "No margin data",
    },
    {
      label: "Credit sales recorded",
      value: financial
        ? formatMoney(financial.receivablesOutstanding)
        : "Unavailable",
    },
  ];
  const financialSnapshot = data.canViewReports ? (
    <section className={css.panel} aria-labelledby="branch-financial-title">
      <header className={css.header}>
        <h2 id="branch-financial-title">Financial snapshot</h2>
        <DashboardWidgetLink href="/reports?category=profitability&report=gross-profit&scope=branch">
          Financial reports
        </DashboardWidgetLink>
      </header>
      <dl className={css.financeMetrics}>
        {financeRows.map(({ label, hint, value }, index) => (
          <div
            key={label}
            className={index === 0 ? css.profitMetric : css.financeMetric}
          >
            <dt>
              {label}
              {hint ? <span>{hint}</span> : null}
            </dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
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
    ...(!data.canViewReports ? ["branch.financial"] : []),
  ]);
  return (
    <>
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
    </>
  );
}

export function DashboardFixedGrid(props: Props) {
  const { overview, setOverviewMode } = useDailyWorkOverview();
  const branchWork = useSearchParams().get("work") === "branch";
  if (overview || branchWork) {
    return (
      <>
        <div className={css.footer}>
          <Link href="/dashboard" className={css.back}>
            ← Branch overview
          </Link>
          {branchWork ? (
            <Link href="/dashboard?work=branches">All branches →</Link>
          ) : null}
        </div>
        {overview ? (
          <DailyWorkQueue
            role={props.role}
            branchId={props.data.branchId}
            refreshKey={props.refreshKey}
            overview
            onOverviewChange={setOverviewMode}
            embedded
          />
        ) : (
          <TodaysPriorities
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
