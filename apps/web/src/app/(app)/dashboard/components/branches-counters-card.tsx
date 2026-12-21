"use client";

import { useState } from "react";
import { IconMapPin } from "@/components/icons";
import { formatMoney } from "@/app/(app)/inventory/utils";
import { lastHeardText } from "../../settings/counters/counter-status";
import {
  COUNTER_HEALTH_LABEL,
  unsyncedSalesTotal,
  type CounterHealth,
  type CounterStatusRow,
} from "../lib/counter-status";
import { DashboardWidgetLink } from "./dashboard-panel";
import { PaginationControls } from "./pagination-controls";
import panel from "./branch-overview.module.css";
import css from "./branches-counters.module.css";
import { InsightStrip } from "./insight-strip";
import { WidgetTitleIcon } from "./widget-title-icon";

/** Branch rows a page. */
const PAGE_SIZE = 4;

export type BranchCountersInput = {
  id: string;
  name: string;
  timezone?: string | null;
  /** Null when the branch's counters could not be read. */
  counters: readonly CounterStatusRow[] | null;
};

/** Each state's colour family: green working, amber late, blue catching up, red broken, grey idle. */
const TONE: Record<CounterHealth, string> = {
  online: "good",
  syncing: "info",
  quiet: "warn",
  sync_stopped: "bad",
  key_revoked: "bad",
  idle: "idle",
  no_computer: "idle",
};

function shortLabel(health: CounterHealth): string {
  return health === "quiet" ? "Check-in delayed" : COUNTER_HEALTH_LABEL[health];
}

function zoneOf(row: BranchCountersInput): string {
  return row.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/**
 * Branches and counters (Dec 19 redesign): one strip of counts, then one row per branch with a
 * chip for each counter, coloured by its state, and when the branch last heard from a counter.
 */
export function BranchesCountersCard({
  rows,
  canManage,
}: {
  rows: readonly BranchCountersInput[];
  canManage: boolean;
}) {
  const [requestedPage, setPage] = useState(0);
  const counters = rows.flatMap((row) => row.counters ?? []);
  const count = (...states: CounterHealth[]) =>
    counters.filter((counter) => states.includes(counter.health)).length;
  const unsynced = unsyncedSalesTotal(counters);
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const page = Math.min(requestedPage, pageCount - 1);
  const start = page * PAGE_SIZE;
  const stats = [
    { label: "Counters", value: counters.length, tone: "" },
    { label: "Checked in", value: count("online", "syncing"), tone: "good" },
    { label: "Delayed", value: count("quiet"), tone: "warn" },
    { label: "Need a look", value: count("sync_stopped", "key_revoked"), tone: "bad" },
  ];

  return (
    <section
      id="branches-counters"
      className={`${panel.panel} ${css.card}`}
      aria-labelledby="branches-counters-title"
    >
      <header className={panel.header}>
        <div>
          <h2 id="branches-counters-title">
            <WidgetTitleIcon title="Branches and counters" spaced />
            Branches and counters
          </h2>
          <p>
            {unsynced
              ? `${unsynced.count} offline ${unsynced.count === 1 ? "sale" : "sales"} (${formatMoney(unsynced.totalMinor / 100)}) waiting to sync`
              : rows.every((row) => row.counters != null)
                ? "No offline sales waiting to sync"
                : "Some counters couldn’t be read"}
          </p>
        </div>
        {canManage ? (
          <DashboardWidgetLink href="/settings/counters">Manage counters</DashboardWidgetLink>
        ) : null}
      </header>
      <dl className={css.stats}>
        {stats.map((stat) => (
          <div key={stat.label} className={stat.tone && stat.value ? css[stat.tone] : undefined}>
            <dt>{stat.label}</dt>
            <dd>{stat.value}</dd>
          </div>
        ))}
      </dl>
      <ul className={css.branches} aria-label="Counters by branch">
        {rows.slice(start, start + PAGE_SIZE).map((row) => {
          const list = row.counters ?? [];
          const heard = Math.max(0, ...list.map((counter) => counter.lastSyncAt ?? 0));
          const broken = list.some((c) => TONE[c.health] === "bad");
          const late = list.some((c) => TONE[c.health] === "warn");
          return (
            <li key={row.id}>
              <span
                className={`${css.pin} ${broken ? css.bad : late ? css.warn : list.length ? css.good : css.idle}`}
                aria-hidden
              >
                <IconMapPin size={14} />
              </span>
              <div className={css.branchText}>
                <strong>{row.name}</strong>
                <span>
                  {row.counters === null
                    ? "Counter status unavailable"
                    : !list.length
                      ? "No active counters"
                      : heard
                        ? `Last heard ${lastHeardText(heard, zoneOf(row)).toLowerCase()}`
                        : "No check-in yet"}
                </span>
              </div>
              <div className={css.chips}>
                {list.map((counter) => (
                  <span
                    key={counter.registerId}
                    className={`${css.chip} ${css[TONE[counter.health]]}`}
                    title={
                      counter.lastSyncAt
                        ? `${counter.label}: ${shortLabel(counter.health)} · last heard ${lastHeardText(counter.lastSyncAt, zoneOf(row)).toLowerCase()}`
                        : `${counter.label}: ${shortLabel(counter.health)}`
                    }
                  >
                    <span className={css.chipDot} aria-hidden />
                    {counter.label}
                    <span className={css.chipState}>{shortLabel(counter.health)}</span>
                  </span>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
      {rows.length > PAGE_SIZE ? (
        <div className={panel.inlinePager}>
          <PaginationControls
            page={page}
            pageCount={pageCount}
            onPrev={() => setPage(page - 1)}
            onNext={() => setPage(page + 1)}
            rangeLabel={`${start + 1}–${Math.min(start + PAGE_SIZE, rows.length)} of ${rows.length} branches`}
          />
        </div>
      ) : null}
      <InsightStrip widget="counters" />
    </section>
  );
}
