"use client";

import Link from "next/link";
import { branchTime } from "@/lib/branch-time";
import { formatMoney } from "@/lib/money";
import type {
  ShiftCashReportResponse,
  ShiftCashRow,
} from "../../reports/lib/types";
import css from "./counters.module.css";

const lkr = (minor: number | null) =>
  minor === null ? "—" : formatMoney(minor / 100);

/** "Short LKR 50.00", "Over LKR 20.00" or "Balanced", for a closed shift's count against expected. */
export function varianceText(minor: number | null): string {
  if (minor === null) return "—";
  if (minor === 0) return "Balanced";
  return `${minor < 0 ? "Short" : "Over"} ${formatMoney(Math.abs(minor) / 100)}`;
}

/** Closed shifts with a difference, newest first, as the report lists them. */
export const shiftsWithDifference = (rows: ReadonlyArray<ShiftCashRow>) =>
  rows.filter((r) => r.status === "closed" && (r.varianceMinor ?? 0) !== 0);

/**
 * P6 #52 (W9 #71): cash by shift from the W10 shift-and-cash report, which is built from what
 * the server holds. Read-only, and it says so: a counter that is offline holds shifts and sales
 * this page has not seen, and nothing here turns an offline operation on or off. Those are
 * decided on the counter, from a signed grant prepared online — never by a button on this page.
 */
export function ShiftCashPanel({
  view,
  failed,
  now = new Date(),
}: {
  view: ShiftCashReportResponse | null;
  failed: boolean;
  now?: Date;
}) {
  const zone = view?.timeZone ?? "UTC";
  const different = view ? shiftsWithDifference(view.shifts) : [];
  return (
    <section className={css.offlinePanel} aria-labelledby="shift-cash-title">
      <h3 id="shift-cash-title" className={css.offlineTitle}>
        Cash by shift
      </h3>
      <p className={css.muted}>
        As of each counter&apos;s last sync. A counter that is offline may hold
        shifts and sales that are not here yet; they appear when it reconnects.
        This page only reports them. Selling offline, offline approvals and cash
        handling are done on the counter, within what was prepared for that
        person while online.
      </p>
      {failed ? (
        <p className={css.muted}>
          Couldn&apos;t read shift cash. It needs access to reports; reload to
          try again.
        </p>
      ) : view === null ? (
        <p className={css.muted}>Checking…</p>
      ) : view.shifts.length === 0 ? (
        <p className={css.muted}>
          No shifts at this branch in the last {view.days} days.
        </p>
      ) : (
        <>
          <p>
            {view.kpis.openShifts} open · {different.length} closed with a
            difference · net difference{" "}
            <strong>{varianceText(view.kpis.netVarianceMinor)}</strong> over{" "}
            {view.days} days
            {view.kpis.offlineShifts > 0
              ? ` · ${view.kpis.offlineShifts} through an offline counter`
              : ""}
          </p>
          <table className={css.shiftTable}>
            <thead>
              <tr>
                <th>Shift</th>
                <th>Counter</th>
                <th>Staff</th>
                <th>Opened</th>
                <th>Expected</th>
                <th>Counted</th>
                <th>Difference</th>
              </tr>
            </thead>
            <tbody>
              {view.shifts.slice(0, 20).map((s) => (
                <tr key={s.shiftId}>
                  <td>
                    {s.shiftNumber}
                    {s.openedOffline ? (
                      <span className={css.rowHint}> · opened offline</span>
                    ) : null}
                  </td>
                  <td>{s.counterLabel}</td>
                  <td>{s.staff.name}</td>
                  <td>
                    {branchTime(new Date(s.openedAt).getTime(), zone, now)}
                  </td>
                  {s.status === "open" ? (
                    <td colSpan={3}>
                      Open — counted cash appears when it closes
                    </td>
                  ) : (
                    <>
                      <td>{lkr(s.expectedCashMinor)}</td>
                      <td>{lkr(s.countedCashMinor)}</td>
                      <td>
                        {varianceText(s.varianceMinor)}
                        {s.varianceNote ? (
                          <div className={css.rowHint}>{s.varianceNote}</div>
                        ) : null}
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          <p className={css.rowHint}>
            Full detail by staff and counter is in{" "}
            <Link href="/reports">Reports</Link>.
          </p>
        </>
      )}
    </section>
  );
}
