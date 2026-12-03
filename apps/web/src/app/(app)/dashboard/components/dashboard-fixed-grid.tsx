"use client";

import type { ComponentType } from "react";
import type { DashboardData } from "../hooks/use-dashboard-data";
import type { DashboardRole } from "../lib/dashboard-role";
import { isDashboardServerUnreachable, isFixedWidgetUnavailable } from "../lib/dashboard-connectivity";
import { FIXED_WIDGET_KEYS } from "../lib/fixed-layout";
import { WIDGET_REGISTRY } from "../widgets/registry";
import { useDailyWorkOverview } from "../hooks/use-daily-work-overview";
import { DailyWorkQueue } from "./daily-work-queue";
import { FixedWidgetLoadError } from "./fixed-widget-load-error";
import { SalesTrendCard } from "./sales-trend-card";
import { TodaysPriorities } from "./todays-priorities";
import css from "../dashboard.module.css";

type Props = {
  role: "owner" | "manager";
  data: DashboardData;
  refreshKey: string | null;
  counterLive: boolean;
};

function widgetBody(key: string): ComponentType<{ data: DashboardData }> | null {
  return WIDGET_REGISTRY.find((w) => w.key === key)?.component ?? null;
}

export function DashboardFixedGrid({
  role,
  data,
  refreshKey,
  counterLive,
}: Props) {
  const { overview, setOverviewMode } = useDailyWorkOverview();
  const keys = FIXED_WIDGET_KEYS[role];
  const [healthKey, secondaryKey] = keys;
  const Health = widgetBody(healthKey);
  const Secondary = widgetBody(secondaryKey);
  const serverUnreachable = isDashboardServerUnreachable(data);
  const titleFor = (key: string) =>
    WIDGET_REGISTRY.find((entry) => entry.key === key)?.title ?? "Widget";

  function renderWidget(key: string, Component: NonNullable<ReturnType<typeof widgetBody>>) {
    const unavailable = isFixedWidgetUnavailable(key, data, serverUnreachable);
    return (
      <>
        {unavailable ? (
          <FixedWidgetLoadError
            title={titleFor(key)}
            onRetry={() => void data.reload()}
          />
        ) : (
          <Component data={data} />
        )}
      </>
    );
  }

  return (
    <>
      <div className={css.dashGridV6}>
        <div className={css.dashGridMain}>
          {overview ? (
            <DailyWorkQueue
              role={role}
              branchId={data.branchId}
              refreshKey={refreshKey}
              overview
              onOverviewChange={setOverviewMode}
              embedded
            />
          ) : (
            <TodaysPriorities
              data={data}
              refreshKey={refreshKey}
              counterLive={counterLive}
              showManagerStockChips={role === "manager"}
              forceUnavailable={serverUnreachable}
            />
          )}
        </div>
        <div className={css.dashGridRightStack}>
          {Health ? (
            <div className={css.dashGridPanel}>{renderWidget(healthKey, Health)}</div>
          ) : null}
          {Secondary ? (
            <div className={css.dashGridPanel}>
              {renderWidget(secondaryKey, Secondary)}
            </div>
          ) : null}
        </div>
      </div>
      <SalesTrendCard
        analyticsBranchId={data.analyticsBranchId}
        fallback={data.salesTrend7d}
      />
    </>
  );
}

export function isV6DashboardRole(
  role: DashboardRole,
): role is "owner" | "manager" {
  return role === "owner" || role === "manager";
}