"use client";

import Link from "next/link";
import { IconPackage } from "@/components/icons";
import { formatMoney } from "@/app/(app)/inventory/utils";
import { usePermissions } from "@/lib/permissions";
import { DashboardPanel } from "../components/dashboard-panel";
import type { DashboardData } from "../hooks/use-dashboard-data";
import list from "../components/widget-list.module.css";

type StockRow = {
  label: string;
  value: number | null | undefined;
  href?: string;
  tone?: string;
};

/** Stock health: the stock value on top, then one row per stock problem. A coloured dot shows only
 * when the row has something to look at, and each row opens the matching inventory list. */
export function InventoryHealthWidget({
  data,
  owner = false,
}: {
  data: DashboardData;
  owner?: boolean;
}) {
  const { permissionKeys } = usePermissions();
  // The same two grants the Purchasing page needs before it opens the reorder suggestions.
  const canOrder =
    permissionKeys.includes("purchasing.manage") && permissionKeys.includes("costs.view");
  const stockValue = owner ? data.ownerStockValue : data.inventory?.stockValue;
  const outOfStock = owner
    ? (data.opsSnapshot?.outOfStock ?? data.inventory?.outOfStock)
    : data.inventory?.outOfStock;
  const lowStock = owner ? data.ownerLowStock : data.inventory?.lowStock;
  const rows: StockRow[] = [
    {
      label: "Out of stock",
      value: outOfStock,
      href: "/inventory?view=out",
      tone: list.dotDanger,
    },
    {
      label: "Low stock",
      value: lowStock,
      href: "/inventory?view=low",
      tone: list.dotWarn,
    },
    {
      label: "Expiring in 30 days",
      value: data.failedSections?.has("Expiry batches")
        ? null
        : (data.nearExpiryReviewCount ?? data.nearExpiryCount),
      href: "/inventory/batches?nearExpiryDays=30",
      tone: list.dotWarn,
    },
    { label: "Dead stock", value: data.deadStockCount },
  ];

  return (
    <DashboardPanel
      title="Stock health"
      insight="stockHealth"
      icon={<IconPackage size={15} />}
      compact
      footerHref="/reports?category=inventory&report=stock-health&scope=branch"
      footerLabel="Inventory report"
    >
      <div className={list.headlineRow}>
        <dl className={list.headline}>
          <dt>Stock value</dt>
          <dd>
            <span className={list.headlineValue}>
              {data.loading ? "…" : stockValue == null ? "—" : formatMoney(stockValue)}
            </span>
          </dd>
        </dl>
        {canOrder && typeof lowStock === "number" && lowStock > 0 ? (
          <Link className={list.inlineAction} href="/purchasing?action=suggest">
            Reorder low stock
          </Link>
        ) : null}
      </div>
      <ul className={`${list.list} ${list.tiles}`} aria-label="Stock problems">
        {rows.map(({ label, value, href, tone }) => {
          const active = typeof value === "number" && value > 0;
          const content = (
            <>
              <span
                aria-hidden="true"
                className={`${list.dot}${active && tone ? ` ${tone}` : ""}`}
              />
              <span className={list.rowTitle}>{label}</span>
              <span className={list.rowValue}>
                {data.loading ? "…" : (value ?? "—")}
              </span>
            </>
          );
          return (
            <li key={label}>
              {href ? (
                <Link className={`${list.row} ${list.dotRow}`} href={href}>
                  {content}
                </Link>
              ) : (
                <div className={`${list.row} ${list.dotRow}`}>{content}</div>
              )}
            </li>
          );
        })}
      </ul>
    </DashboardPanel>
  );
}
