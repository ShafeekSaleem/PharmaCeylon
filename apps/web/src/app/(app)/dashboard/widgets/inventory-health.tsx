"use client";

import Link from "next/link";
import { IconPackage } from "@/components/icons";
import { formatMoney } from "@/app/(app)/inventory/utils";
import { DashboardPanel } from "../components/dashboard-panel";
import type { DashboardData } from "../hooks/use-dashboard-data";
import css from "../components/branch-overview.module.css";

export function InventoryHealthWidget({
  data,
  owner = false,
}: {
  data: DashboardData;
  owner?: boolean;
}) {
  const stockValue = owner ? data.ownerStockValue : data.inventory?.stockValue;
  const outOfStock = owner
    ? (data.opsSnapshot?.outOfStock ?? data.inventory?.outOfStock)
    : data.inventory?.outOfStock;
  const signals = [
    {
      label: "Stock value",
      value: stockValue == null ? null : formatMoney(stockValue),
    },
    { label: "Out of stock", value: outOfStock, tone: css.negative },
    {
      label: "Low stock",
      tone: css.warning,
      value: owner ? data.ownerLowStock : data.inventory?.lowStock,
    },
    {
      label: "Expiring within 30 days",
      value: data.failedSections?.has("Expiry batches") ? null : data.nearExpiryReviewCount ?? data.nearExpiryCount,
      tone: css.warning,
    },
    { label: "Dead stock", value: data.deadStockCount },
  ];

  return (
    <DashboardPanel
      title="Inventory Health"
      icon={<IconPackage size={15} />}
      compact
      footerHref="/reports?category=inventory&report=stock-health&scope=branch"
      footerLabel="Inventory report"
    >
      <dl className={css.inventoryMetrics}>
        {signals.map(({ label, value, tone }) => (
          <div
            key={label}
            className={
              label === "Stock value"
                ? css.stockValue
                : typeof value === "number" && value > 0
                  ? tone
                  : undefined
            }
          >
            <dt>{label}</dt>
            <dd>{data.loading ? "…" : (value ?? "—")}</dd>
          </div>
        ))}
      </dl>
      <div className={css.inventoryActions}>
        <Link className={css.action} href="/inventory?view=low">
          Review low stock
        </Link>
        <Link
          className={css.action}
          href="/inventory/batches?nearExpiryDays=30"
        >
          View expiring batches
        </Link>
      </div>
    </DashboardPanel>
  );
}
