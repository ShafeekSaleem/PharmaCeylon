"use client";

import { DashboardFixedGrid } from "../components/dashboard-fixed-grid";
import type { DashboardData } from "../hooks/use-dashboard-data";
import type { UseDashboardLayoutResult } from "../hooks/use-dashboard-layout";
import type { WidgetDef } from "../widgets/types";

type Props = {
  data: DashboardData;
  catalog: WidgetDef[];
  layout: UseDashboardLayoutResult;
  refreshKey: string | null;
  counterLive: boolean;
};

export function ManagerDashboard({
  data,
  catalog,
  layout,
  refreshKey,
  counterLive,
}: Props) {
  return (
    <DashboardFixedGrid
      role="manager"
      data={data}
      refreshKey={refreshKey}
      counterLive={counterLive}
      catalog={catalog}
      layout={layout}
    />
  );
}
