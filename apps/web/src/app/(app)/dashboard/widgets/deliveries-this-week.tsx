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

/** Purchase orders expected at this branch in the next seven days, and any that are late. */
export function DeliveriesThisWeekWidget({ data }: { data: DashboardData }) {
  const [page, setPage] = useState(0);
  if (!data.canViewPurchasing) return null;
  const today = branchDateKey(data.salesMetrics?.timezone);
  const rows = data.openPoListFull
    .filter((po) => po.expectedOn)
    .map((po) => ({ po, timing: deliveryTiming(po.expectedOn!, today) }))
    .filter(({ timing }) => timing.days <= 7)
    .sort((a, b) => a.timing.days - b.timing.days);
  const pageCount = Math.max(1, Math.ceil(rows.length / DELIVERIES_PAGE_SIZE));
  const current = Math.min(page, pageCount - 1);
  const start = current * DELIVERIES_PAGE_SIZE;
  return (
    <DashboardPanel
      title="Deliveries this week"
      subtitle="Purchase orders expected here"
      footerHref="/purchasing"
      footerLabel="Purchasing"
      compact
    >
      {data.failedSections.has("Purchase orders") ? (
        <p className={list.empty}>Purchase orders unavailable.</p>
      ) : rows.length === 0 ? (
        <p className={list.empty}>
          {data.loading ? "Loading deliveries…" : "No deliveries expected this week."}
        </p>
      ) : (
        <>
          <ul className={list.list} aria-label="Deliveries this week">
            {paginate(rows, current, DELIVERIES_PAGE_SIZE).map(({ po, timing }) => (
              <li key={po.id}>
                <Link className={list.row} href={`/purchasing?po=${po.id}`}>
                  <span>
                    <span className={list.rowTitle}>{po.supplier.name}</span>
                    <span className={list.rowDetail}>{po.poNumber}</span>
                  </span>
                  <span
                    className={`${list.badge}${timing.tone === "late" ? ` ${list.late}` : timing.tone === "soon" ? ` ${list.soon}` : ""}`}
                  >
                    {timing.text}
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
