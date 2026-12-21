"use client";

import { useState } from "react";
import Link from "next/link";
import { DISPLAY_LOCALE } from "@pharmaceylon/shared";
import { branchDateKey } from "@/lib/branch-date";
import { DashboardPanel } from "../components/dashboard-panel";
import { PaginationControls } from "../components/pagination-controls";
import type { DashboardData } from "../hooks/use-dashboard-data";
import { paginate } from "../lib/paginate";
import list from "../components/widget-list.module.css";

/** Three rows in a narrow card, so the card stays short and pages through the rest. */
export const DELIVERIES_PAGE_SIZE = 3;

const DAY_MS = 86_400_000;

function dayNumber(key: string): number {
  const [y, m, d] = key.slice(0, 10).split("-").map(Number);
  return Date.UTC(y!, (m ?? 1) - 1, d ?? 1) / DAY_MS;
}

/** When an expected delivery stands against the branch's today: late, today or a weekday. */
export function deliveryTiming(
  expectedOn: string,
  today: string,
): { text: string; tone: "late" | "soon" | "neutral"; days: number } {
  const days = dayNumber(expectedOn) - dayNumber(today);
  if (days < 0) {
    const late = -days;
    return { text: `${late} ${late === 1 ? "day" : "days"} late`, tone: "late", days };
  }
  if (days === 0) return { text: "Today", tone: "soon", days };
  const date = new Date(dayNumber(expectedOn) * DAY_MS);
  return {
    text: new Intl.DateTimeFormat(DISPLAY_LOCALE, {
      weekday: "short",
      day: "numeric",
      timeZone: "UTC",
    }).format(date),
    tone: "neutral",
    days,
  };
}

export type DeliveryRow = {
  id: string;
  supplierName: string;
  poNumber: string;
  timing: ReturnType<typeof deliveryTiming>;
  /** Shown after the order number when the card covers more than one branch. */
  branchName?: string;
  /** Runs before the link opens, for example to switch to the order's branch. */
  onOpen?: () => void;
};

/** Open purchase orders with an expected date no more than seven days ahead, soonest first. */
export function upcomingDeliveries<T extends { expectedOn?: string | null }>(
  orders: T[],
  today: string,
): Array<{ order: T; timing: ReturnType<typeof deliveryTiming> }> {
  return orders
    .filter((order) => order.expectedOn)
    .map((order) => ({ order, timing: deliveryTiming(order.expectedOn!, today) }))
    .filter(({ timing }) => timing.days <= 7)
    .sort((a, b) => a.timing.days - b.timing.days);
}

/** The Deliveries this week card: three rows a page, each opening its purchase order. */
export function DeliveriesCard({
  rows,
  subtitle,
  loading = false,
  unavailable = false,
}: {
  rows: DeliveryRow[];
  subtitle: string;
  loading?: boolean;
  unavailable?: boolean;
}) {
  const [page, setPage] = useState(0);
  const pageCount = Math.max(1, Math.ceil(rows.length / DELIVERIES_PAGE_SIZE));
  const current = Math.min(page, pageCount - 1);
  const start = current * DELIVERIES_PAGE_SIZE;
  return (
    <DashboardPanel
      title="Deliveries this week"
      subtitle={subtitle}
      footerHref="/purchasing?status=receivable"
      footerLabel="Purchasing"
      compact
      insight="deliveries"
    >
      {unavailable ? (
        <p className={list.empty}>Purchase orders unavailable.</p>
      ) : rows.length === 0 ? (
        <p className={list.empty}>
          {loading ? "Loading deliveries…" : "No deliveries expected this week."}
        </p>
      ) : (
        <>
          <ul className={list.list} aria-label="Deliveries this week">
            {paginate(rows, current, DELIVERIES_PAGE_SIZE).map((row) => (
              <li key={row.id}>
                <Link
                  className={list.row}
                  href={`/purchasing?po=${row.id}`}
                  onClick={row.onOpen}
                >
                  <span>
                    <span className={list.rowTitle}>{row.supplierName}</span>
                    <span className={list.rowDetail}>
                      {[row.poNumber, row.branchName].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span
                    className={`${list.badge}${row.timing.tone === "late" ? ` ${list.late}` : row.timing.tone === "soon" ? ` ${list.soon}` : ""}`}
                  >
                    {row.timing.text}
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
            rangeLabel={`${start + 1}–${Math.min(start + DELIVERIES_PAGE_SIZE, rows.length)} of ${rows.length}`}
          />
        </>
      )}
    </DashboardPanel>
  );
}

/** Purchase orders expected at this branch in the next seven days, and any that are late. */
export function DeliveriesThisWeekWidget({ data }: { data: DashboardData }) {
  if (!data.canViewPurchasing) return null;
  const today = branchDateKey(data.salesMetrics?.timezone);
  return (
    <DeliveriesCard
      subtitle="Purchase orders expected here"
      loading={data.loading}
      unavailable={data.failedSections.has("Purchase orders")}
      rows={upcomingDeliveries(data.openPoListFull, today).map(({ order, timing }) => ({
        id: order.id,
        supplierName: order.supplier.name,
        poNumber: order.poNumber,
        timing,
      }))}
    />
  );
}
