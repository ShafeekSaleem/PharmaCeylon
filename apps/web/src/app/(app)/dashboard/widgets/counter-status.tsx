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
import { varianceText } from "../../settings/counters/shift-cash-panel";
import type { ShiftCashReportResponse } from "../../reports/lib/types";
import { DashboardPanel } from "../components/dashboard-panel";
import type { DashboardData } from "../hooks/use-dashboard-data";
import {
  COUNTER_HEALTH_LABEL,
  COUNTER_HEALTH_WARN,
  counterStatusRows,
  shiftVariances,
  unsyncedSalesTotal,
} from "../lib/counter-status";
import css from "../dashboard.module.css";

type Loaded = {
  counters: TerminalCounterView[] | null;
  journals: CounterJournalSyncStatus | null;
  shiftCash: ShiftCashReportResponse | null;
  failed: boolean;
};

/**
 * W9 #71: the branch's counters at a glance: online, not heard from, syncing or stopped, and
 * when each last synced; whether the web checkout fallback is on; offline sales waiting on a stock
 * case; and the latest shifts whose cash count differed. Information only: everything here is as
 * of each counter's last sync, and nothing on this card changes what a counter may do.
 */
export function CounterStatusWidget({ data }: { data: DashboardData }) {
  const { permissionKeys, accessResolved } = usePermissions();
  const { rollout } = useBranchRollout();
  const canManage = permissionKeys.includes("tenant.management");
  const canReport = permissionKeys.includes("reports.view");
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    if (!accessResolved || !canManage) return;
    let cancelled = false;
    const quiet = <T,>(p: Promise<T>) => p.catch(() => null);
    Promise.all([
      quiet(countersApi.counters()),
      quiet(countersApi.journalStatus()),
      canReport ? quiet(countersApi.shiftCash()) : Promise.resolve(null),
    ]).then(([counters, journals, shiftCash]) => {
      if (cancelled) return;
      setLoaded({ counters, journals, shiftCash, failed: counters === null });
    });
    return () => {
      cancelled = true;
    };
  }, [accessResolved, canManage, canReport, data.branchId, data.lastUpdatedAt]);

  const zone = loaded?.journals?.timezone ?? loaded?.shiftCash?.timeZone ?? "UTC";
  const rows = loaded?.counters ? counterStatusRows(loaded.counters, loaded.journals) : [];
  const lastSync = rows.reduce<number | null>(
    (latest, r) => (r.lastSyncAt !== null && (latest === null || r.lastSyncAt > latest) ? r.lastSyncAt : latest),
    null,
  );
  const stockCases = rows.reduce((sum, r) => sum + r.openStockCases, 0);
  const unsynced = unsyncedSalesTotal(rows);
  const variances = loaded?.shiftCash ? shiftVariances(loaded.shiftCash.shifts) : [];
  const live = currentRollout(rollout);

  return (
    <DashboardPanel
      title="Counters"
      subtitle="As of each counter's last sync"
      icon={<IconMonitor size={15} />}
      compact
      footerHref="/settings/counters"
      footerLabel="Manage counters"
      footerMeta={lastSync !== null ? `Last sync ${lastHeardText(lastSync, zone)}` : undefined}
    >
      {live?.state === "fallback" && live.fallback ? (
        <p className={css.muted} role="status" data-testid="fallback-active">
          <strong>Web checkout fallback is on</strong> until{" "}
          {branchTime(new Date(live.fallback.endsAt).getTime(), zone)}. Sales may be taken in the
          browser as well as at the counters.
        </p>
      ) : null}
      {accessResolved && !canManage ? (
        <p className={css.emptyState}>Counter status needs branch management access.</p>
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
          <Link href="/settings/counters">Settings → Counters</Link>.
        </p>
      ) : (
        <>
          <ul className={css.pipelineList} aria-label="Counter status">
            {rows.map((row) => (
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
                  style={COUNTER_HEALTH_WARN.has(row.health) ? { color: "var(--pc-danger, #b42318)", fontWeight: 600 } : undefined}
                >
                  {COUNTER_HEALTH_LABEL[row.health]}
                </span>
              </li>
            ))}
          </ul>
          {unsynced ? (
            <p className={css.muted} style={{ marginTop: "0.5rem" }} data-testid="unsynced-sales">
              <strong>
                {unsynced.count} offline {unsynced.count === 1 ? "sale" : "sales"} ·{" "}
                {formatMoney(unsynced.totalMinor / 100)}
              </strong>{" "}
              waiting to upload (counter report: {lastHeardText(unsynced.reportedAt, zone).toLowerCase()}).
              They aren&apos;t in the sales figures until they upload.
            </p>
          ) : null}
          {stockCases > 0 ? (
            <p className={css.muted} style={{ marginTop: "0.5rem" }}>
              <Link href="/inventory/stock-cases">
                {stockCases} offline {stockCases === 1 ? "sale waits" : "sales wait"} on a stock case
              </Link>
            </p>
          ) : null}
          {loaded.shiftCash ? (
            <div style={{ marginTop: "0.5rem" }} aria-label="Cash variance by shift">
              <p className={css.muted} style={{ margin: 0 }}>
                Cash by shift, last {loaded.shiftCash.days} days: net{" "}
                <strong>{varianceText(loaded.shiftCash.kpis.netVarianceMinor)}</strong>
                {loaded.shiftCash.kpis.openShifts > 0 ? ` · ${loaded.shiftCash.kpis.openShifts} open` : ""}
              </p>
              {variances.length > 0 ? (
                <ul className={css.pipelineList}>
                  {variances.map((shift) => (
                    <li key={shift.shiftId}>
                      <div>
                        {shift.shiftNumber} · {shift.counterLabel}
                        <span className={css.muted}> · {shift.staff.name}</span>
                      </div>
                      <span>{varianceText(shift.varianceMinor)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={css.muted} style={{ margin: 0 }}>
                  Every closed shift balanced.
                </p>
              )}
            </div>
          ) : null}
        </>
      )}
    </DashboardPanel>
  );
}

