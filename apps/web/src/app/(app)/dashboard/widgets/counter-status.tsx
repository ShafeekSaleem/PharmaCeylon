"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type {
  CounterJournalSyncStatus,
  TerminalCounterView,
} from "@pharmaceylon/shared";
import { IconMonitor } from "@/components/icons";
import { branchTime } from "@/lib/branch-time";
import { formatMoney } from "@/lib/money";
import { currentRollout, useBranchRollout } from "@/lib/branch-rollout";
import { usePermissions } from "@/lib/permissions";
import { countersApi } from "../../settings/counters/counters-api";
import { lastHeardText } from "../../settings/counters/counter-status";
import { PaginationControls } from "../components/pagination-controls";
import { DashboardPanel } from "../components/dashboard-panel";
import type { DashboardData } from "../hooks/use-dashboard-data";
import {
  COUNTER_HEALTH_LABEL,
  counterStatusRows,
  unsyncedSalesTotal,
} from "../lib/counter-status";
import css from "../dashboard.module.css";
import overview from "../components/branch-overview.module.css";

type Loaded = {
  counters: TerminalCounterView[] | null;
  journals: CounterJournalSyncStatus | null;
  failed: boolean;
};

/** Reads the selected branch’s counter and sync status. */
function useCounterStatus(data: DashboardData) {
  const { permissionKeys, accessResolved } = usePermissions();
  const canManage = permissionKeys.includes("tenant.management");
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    if (!accessResolved || !canManage) return;
    let cancelled = false;
    const quiet = <T,>(request: Promise<T>) => request.catch(() => null);
    void Promise.all([
      quiet(countersApi.counters()),
      quiet(countersApi.journalStatus()),
    ]).then(([counters, journals]) => {
      if (!cancelled)
        setLoaded({
          counters: counters?.filter(({ isActive }) => isActive) ?? null,
          journals,
          failed: counters === null,
        });
    });
    return () => {
      cancelled = true;
    };
  }, [accessResolved, canManage, data.branchId, data.lastUpdatedAt]);

  return loaded;
}

export function CounterStatusWidget({ data }: { data: DashboardData }) {
  const { permissionKeys, accessResolved } = usePermissions();
  const { rollout } = useBranchRollout();
  const canManage = permissionKeys.includes("tenant.management");
  const loaded = useCounterStatus(data);
  const zone =
    loaded?.journals?.timezone ?? data.salesMetrics?.timezone ?? "UTC";
  const rows = loaded?.counters
    ? counterStatusRows(loaded.counters, loaded.journals)
    : [];
  const [requestedPage, setPage] = useState(0);
  const pageSize = 3;
  const pageCount = Math.ceil(rows.length / pageSize);
  const page = Math.min(requestedPage, Math.max(0, pageCount - 1));
  const start = page * pageSize;
  const stockCases = rows.reduce((sum, r) => sum + r.openStockCases, 0);
  const unsynced = unsyncedSalesTotal(rows);
  const live = currentRollout(rollout);

  return (
    <DashboardPanel
      title="Counter status"
      subtitle="Last reported by each counter"
      icon={<IconMonitor size={15} />}
      compact
      footerHref="/settings/counters"
      footerLabel="Manage counters"
    >
      {live?.state === "fallback" && live.fallback ? (
        <p className={css.muted} role="status" data-testid="fallback-active">
          <strong>Web checkout fallback is on</strong> until{" "}
          {branchTime(new Date(live.fallback.endsAt).getTime(), zone)}. Sales
          may be taken in the browser as well as at the counters.
        </p>
      ) : null}
      {accessResolved && !canManage ? (
        <p className={css.emptyState}>
          Counter status needs branch management access.
        </p>
      ) : loaded === null ? (
        <p className={css.emptyState} role="status">
          Loading…
        </p>
      ) : loaded.failed ? (
        <p className={css.emptyState} role="alert">
          Couldn&apos;t read the counters. Reload to try again.
        </p>
      ) : rows.length === 0 ? (
        <p className={css.emptyState}>
          No counters at this branch yet. Set them up in{" "}
          <Link href="/settings/counters" className={css.panelFooterLink}>
            Settings → Counters
          </Link>
          .
        </p>
      ) : (
        <>
          <ul className={css.pipelineList} aria-label="Counter status">
            {rows.slice(start, start + pageSize).map((row) => (
              <li key={row.registerId}>
                <div>
                  <strong>{row.label}</strong>
                  <span className={css.muted}>
                    {row.lastSyncAt !== null
                      ? ` · last sync ${lastHeardText(row.lastSyncAt, zone)}`
                      : " · not synced yet"}
                  </span>
                </div>
                <span
                  title={row.detail ?? undefined}
                  className={`${overview.counterPill} ${overview[row.health]}`}
                >
                  <span aria-hidden className={overview.dot} />
                  {row.health === "quiet"
                    ? "Check-in delayed"
                    : COUNTER_HEALTH_LABEL[row.health]}
                </span>
              </li>
            ))}
          </ul>
          <PaginationControls
            page={page}
            pageCount={pageCount}
            onPrev={() => setPage(page - 1)}
            onNext={() => setPage(page + 1)}
            rangeLabel={`${start + 1}–${Math.min(start + pageSize, rows.length)} of ${rows.length} counters`}
          />
          {unsynced ? (
            <p
              className={css.muted}
              style={{ marginTop: "0.5rem" }}
              data-testid="unsynced-sales"
            >
              <strong>
                {unsynced.count} offline{" "}
                {unsynced.count === 1 ? "sale" : "sales"} ·{" "}
                {formatMoney(unsynced.totalMinor / 100)}
              </strong>{" "}
              waiting to upload (counter report:{" "}
              {lastHeardText(unsynced.reportedAt, zone).toLowerCase()}). They
              aren&apos;t in the sales figures until they upload.
            </p>
          ) : null}
          {stockCases > 0 ? (
            <p className={css.muted} style={{ marginTop: "0.5rem" }}>
              <Link
                href="/inventory/stock-cases"
                className={css.panelFooterLink}
              >
                {stockCases} offline{" "}
                {stockCases === 1 ? "sale waits" : "sales wait"} on a stock case
              </Link>
            </p>
          ) : null}
        </>
      )}
    </DashboardPanel>
  );
}
