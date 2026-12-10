"use client";

import { useMemo } from "react";
import { IconSearch } from "@/components/icons";
import { formatMoney } from "@/app/(app)/inventory/utils";
import { CounterHandoff } from "@/components/ui";
import { CATALOG_ROLES } from "@/lib/role-access";
import {
  AttentionTicker,
  type TickerItem,
} from "../components/attention-ticker";
import { DashboardCanvas } from "../components/dashboard-canvas";
import { HeroBand } from "../components/hero-band";
import { QuickActionsBar } from "../components/quick-actions-bar";
import type { DashboardData } from "../hooks/use-dashboard-data";
import type { UseDashboardLayoutResult } from "../hooks/use-dashboard-layout";
import { useCustomerBreakdown } from "../hooks/use-customer-breakdown";
import css from "../dashboard.module.css";
import type { WidgetDef } from "../widgets/types";

type Props = {
  data: DashboardData;
  catalog: WidgetDef[];
  layout: UseDashboardLayoutResult;
};

export function CashierDashboard({ data, catalog, layout }: Props) {
  const {
    loading,
    todaySalesTotal,
    todaySalesCount,
    salesTrendLabel,
    salesTrendPositive,
    billsTrendLabel,
    billsTrendPositive,
    pharmacistHolds,
    returnsTodayCount,
    returnsTodayTotal,
    hourlyToday,
    lowStockRows,
    branchId,
  } = data;

  // D-W4, P7 #53: selling, held bills and returns are at the counter in PharmaCeylon POS, so the
  // cashier dashboard shows their figures and no till shortcuts (see lib/pos-links).
  const rxWaiting = data.salesMetrics?.holds.pharmacist ?? 0;
  const { data: breakdown } = useCustomerBreakdown(branchId);

  const tickerItems: TickerItem[] = useMemo(() => {
    const items: TickerItem[] = [];
    if (rxWaiting > 0) {
      items.push({
        key: "rx",
        count: rxWaiting,
        label: "prescription items waiting verification",
        tone: "danger",
        href: "/prescriptions",
      });
    }
    if ((data.lowStockCount ?? 0) > 0) {
      items.push({
        key: "low",
        count: data.lowStockCount ?? 0,
        label: "items low on stock at counter",
        tone: "warning",
        href: "/inventory?view=low",
      });
    }
    if (returnsTodayCount > 0) {
      items.push({
        key: "ret",
        count: returnsTodayCount,
        label: `returns today · ${formatMoney(returnsTodayTotal)}`,
        tone: "info",
        href: "/returns",
      });
    }
    return items;
  }, [
    rxWaiting,
    data.lowStockCount,
    returnsTodayCount,
    returnsTodayTotal,
  ]);

  return (
    <>
      <CounterHandoff
        variant="counter_only"
        branchName={data.branchName || "your branch"}
        action="Sell, recall held bills and process returns"
      />
      <QuickActionsBar
        title="Cashier Quick Actions"
        actions={[
          {
            href: "/products?scope=reference",
            label: "Price Check",
            icon: <IconSearch size={18} />,
            roles: CATALOG_ROLES,
            tone: "info",
          },
        ]}
      />

      <HeroBand
        label={
          data.salesMetrics?.scope === "personal"
            ? "Your Sales Today"
            : "Branch Sales Today"
        }
        value={data.salesMetrics ? formatMoney(todaySalesTotal) : "—"}
        scope="Business day · vs yesterday"
        loading={loading}
        sparkline={hourlyToday}
        trend={
          salesTrendLabel
            ? {
                label: salesTrendLabel,
                direction: salesTrendPositive ? "up" : "down",
              }
            : undefined
        }
        secondary={[
          {
            key: "bills",
            label: "Bills Processed",
            value: todaySalesCount,
            meta: "Posted today",
            trend: billsTrendLabel
              ? {
                  label: billsTrendLabel,
                  direction: billsTrendPositive ? "up" : "down",
                }
              : undefined,
            href: "/sales",
            linkLabel: "View sales",
          },
          {
            key: "customers",
            label: "Branch Customers Today",
            value: breakdown?.total ?? "—",
            meta: breakdown ? (
              <span className={css.heroBreakdownRow}>
                <span className={css.heroBreakdownItem}>
                  <i
                    className={css.heroBreakdownDot}
                    style={{ background: "var(--pc-muted-fg)" }}
                  />
                  {breakdown.walkIn} walk-in
                </span>
                <span className={css.heroBreakdownItem}>
                  <i
                    className={css.heroBreakdownDot}
                    style={{ background: "var(--pc-primary)" }}
                  />
                  {breakdown.registered} registered
                </span>
              </span>
            ) : undefined,
            href: "/customers",
            linkLabel: "Find customer",
          },
        ]}
      />

      <AttentionTicker
        items={tickerItems}
        loading={loading}
        unavailable={data.failedSections.size > 0}
        allClearText="No counter alerts — all clear"
      />

      <DashboardCanvas
        catalog={catalog}
        layout={layout.layout}
        data={data}
        isEditing={layout.isEditing}
        loading={layout.loading}
        onLayoutChange={layout.updateLayout}
        onRemoveWidget={layout.removeWidget}
      />
    </>
  );
}
