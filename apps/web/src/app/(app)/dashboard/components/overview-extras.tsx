"use client";
import { DISPLAY_LOCALE } from "@pharmaceylon/shared";
import Link from "next/link";
import { IconClipboardList, IconMonitor } from "@/components/icons";
import { useDailyWork } from "../hooks/use-daily-work";
import { dashboardHref } from "../lib/pos-links";
import {
  COUNTER_HEALTH_LABEL,
  COUNTER_HEALTH_WARN,
  type CounterStatusRow,
} from "../lib/counter-status";
import css from "./management.module.css";

export function PendingApprovals({
  branchId,
  current,
  refresh,
  open,
}: {
  branchId: string | null;
  current: boolean;
  refresh: number;
  open: (id: string, href: string) => void;
}) {
  const work = useDailyWork(
    branchId,
    String(refresh),
    "approvals",
    4,
    current ? undefined : { scope: "branches" },
  );
  const url =
    "/dashboard?work=" +
    (current ? "branch" : "branches") +
    "&filter=approvals";
  const data = work.data;
  return (
    <section>
      <header>
        <i>
          <IconClipboardList />
        </i>
        <h2>Pending approvals</h2>
        <Link href={url}>Daily work</Link>
      </header>
      {work.error ? (
        <p role="alert">
          Unable to load approvals. <button onClick={work.reload}>Retry</button>
        </p>
      ) : !data ? (
        <p>Loading decisions…</p>
      ) : (
        <>
          {data.branches?.some((b) => b.status !== "ok") && (
            <p role="status">Some branches are unavailable.</p>
          )}
          <aside>
            {data.total
              ? (data.truncated ? "At least " : "") +
                data.total +
                " awaiting your decision"
              : "No pending decisions"}
          </aside>
          {data.items.map((item) => {
            const href = dashboardHref(item.href),
              id = item.branchId ?? branchId;
            return (
              <button
                key={id + ":" + item.id}
                className={css.row}
                onClick={() =>
                  href && id ? open(id, href) : branchId && open(branchId, url)
                }
              >
                <span>
                  {item.title}
                  <small>
                    {[item.branchName, item.reference, item.assignee?.name]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                </span>
                <b className={item.overdue ? css.bad : ""}>
                  {item.overdue ? "Overdue" : "Review"}
                </b>
              </button>
            );
          })}
        </>
      )}
    </section>
  );
}
type Branch = { id: string; name: string; counters: CounterStatusRow[] | null };
export function Connectivity({
  rows,
  open,
  loading,
}: {
  rows: Branch[];
  open: (id: string, href: string) => void;
  loading: boolean;
}) {
  const items = rows
    .flatMap((b) =>
      (b.counters?.length ? b.counters : [null]).map((c) => ({
        b,
        c,
        attention:
          c &&
          (COUNTER_HEALTH_WARN.has(c.health) ||
            c.openStockCases > 0 ||
            !!c.unsyncedSales),
      })),
    )
    .sort((a, b) => Number(!!b.attention) - Number(!!a.attention));
  return (
    <section>
      <header>
        <i>
          <IconMonitor />
        </i>
        <h2>Branch &amp; counter connectivity</h2>
      </header>
      {!items.length && (
        <p>{loading ? "Loading counters…" : "Counter status unavailable"}</p>
      )}
      {items.map(({ b, c, attention }) => (
        <button
          className={css.row}
          key={b.id + ":" + c?.registerId}
          onClick={() => open(b.id, "/settings/counters")}
        >
          <span>
            {b.name}
            {c && " · " + c.label}
            {c && (
              <small>
                {[
                  c.lastSyncAt
                    ? "Last check-in " + new Date(c.lastSyncAt).toLocaleString(DISPLAY_LOCALE)
                    : "No check-in",
                  c.unsyncedSales &&
                    c.unsyncedSales.count +
                      " unsynced · LKR " +
                      (c.unsyncedSales.totalMinor / 100).toLocaleString(DISPLAY_LOCALE),
                  c.openStockCases > 0 && c.openStockCases + " stock cases",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
            )}
          </span>
          <b className={attention ? css.warn : ""}>
            {c
              ? COUNTER_HEALTH_LABEL[c.health]
              : b.counters
                ? "Set up counters"
                : "Unavailable"}
          </b>
        </button>
      ))}
    </section>
  );
}
