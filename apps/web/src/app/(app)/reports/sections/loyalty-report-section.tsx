"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  DISPLAY_LOCALE,
  LOYALTY_DIRECTORY_LAPSING,
  formatDayMonth,
  type LoyaltyReport,
} from "@pharmaceylon/shared";
import { formatCompactMoney, formatMoney } from "@/lib/money";
import { TierBadge } from "../../customers/loyalty/tier-badge";
import { TIER_CHANGE_LABELS, formatCount, formatPoints, memberSharePercent } from "../../customers/loyalty/loyalty-display";
import { fetchLoyaltyReport } from "../lib/fetchers";
import type { ExportPayload, OnExportData } from "../lib/types";
import css from "../reports.module.css";
import l from "./loyalty-report.module.css";

type Props = { days: number; onExportData: OnExportData };

const MONTH = new Intl.DateTimeFormat(DISPLAY_LOCALE, { month: "short", timeZone: "UTC" });
const COMPACT = new Intl.NumberFormat(DISPLAY_LOCALE, { notation: "compact", maximumFractionDigits: 1 });

/** "Dec" for "2026-12". */
export function monthLabel(key: string) {
  return MONTH.format(new Date(`${key}-01T00:00:00Z`));
}

/** The figure over a bar: whole up to 9,999, then "12.5k", so it stays as narrow as its bar. */
export function barLabel(points: number): string {
  return points < 10_000 ? formatCount(points) : COMPACT.format(points);
}

type Bar = { key: string; label: string; value: number; valueLabel: string };

/** A name and its figure over a full-width bar, scaled to the largest in the list. */
function Bars({ rows, empty }: { rows: Bar[]; empty: string }) {
  if (rows.length === 0) return <p className={l.note}>{empty}</p>;
  const max = Math.max(1, ...rows.map((row) => row.value));
  return (
    <ul className={l.bars}>
      {rows.map((row) => (
        <li key={row.key}>
          <span>{row.label}</span>
          <b>{row.valueLabel}</b>
          <i aria-hidden="true">
            <i style={{ width: `${(row.value / max) * 100}%` }} />
          </i>
        </li>
      ))}
    </ul>
  );
}

/**
 * C1 #397 phase 6: Reports › Rewards. Who the members are by tier, points earned, used and expired
 * by month, tier moves, members' share of sales and average sale by tier, points by branch, and
 * members who have stopped coming. The whole pharmacy: points belong to the member, not a branch.
 */
export function LoyaltyReportSection({ days: wanted, onExportData }: Props) {
  /** The report on screen with the dates it is for, which lag the ones picked while it loads. */
  const [loaded, setLoaded] = useState<{ days: number; data: LoyaltyReport } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchLoyaltyReport(wanted)
      .then((res) => {
        if (!cancelled) setLoaded({ days: wanted, data: res });
      })
      .catch((e) => {
        if (cancelled) return;
        setLoaded(null);
        setError(e instanceof Error ? e.message : "The rewards report didn't load.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [wanted]);

  useEffect(() => {
    if (!loaded) {
      onExportData(null);
      return;
    }
    const { days, data } = loaded;
    const payload: ExportPayload = {
      filename: `rewards-${days}d.csv`,
      headers: ["Month", "Points earned", "Points used", "Points expired"],
      rows: data.byMonth.map((m) => [m.month, m.earned, m.used, m.expired]),
    };
    onExportData(payload);
    return () => onExportData(null);
  }, [loaded, onExportData]);

  if (error) return <div className={css.errorState}>{error}</div>;
  if (loading && !loaded) return <p className={l.note}>Loading the rewards report…</p>;
  if (!loaded) return null;
  const { days, data } = loaded;

  const share = memberSharePercent(data.salesShare);
  const peak = Math.max(1, ...data.byMonth.flatMap((m) => [m.earned, m.used, m.expired]));
  const expired = data.byMonth.reduce((sum, m) => sum + m.expired, 0);
  const series = [
    { key: "earned", label: "Earned", tone: l.earned },
    { key: "used", label: "Used", tone: l.used },
    ...(expired > 0 ? [{ key: "expired", label: "Expired", tone: l.expired } as const] : []),
  ] as { key: "earned" | "used" | "expired"; label: string; tone: string }[];
  const { lapsing, expiringSoon, members, tierMovements } = data;

  return (
    <div className={l.report} aria-busy={loading}>
      <dl className={l.figures}>
        <div>
          <dt>Members</dt>
          <dd>{formatCount(members.active)}</dd>
          <dd className={l.sub}>
            {formatCount(members.joined)} joined
            {members.left ? `, ${formatCount(members.left)} left` : ""} in these {days} days
          </dd>
        </div>
        <div>
          <dt>Points owed to members</dt>
          <dd>{formatMoney(data.outstanding.value)}</dd>
          <dd className={l.sub}>{formatPoints(data.outstanding.points)} not used yet</dd>
        </div>
        <div>
          <dt>Members&apos; share of sales</dt>
          <dd>{share == null ? "—" : `${share}%`}</dd>
          <dd className={l.sub}>
            {share == null
              ? "No sales in these dates"
              : `${formatCompactMoney(data.salesShare.memberSales)} of ${formatCompactMoney(data.salesShare.allSales)}`}
          </dd>
        </div>
        <div>
          <dt>Points expiring in {expiringSoon.days} days</dt>
          <dd>{expiringSoon.points ? formatCount(expiringSoon.points) : "None"}</dd>
          <dd className={l.sub}>
            {formatCount(expiringSoon.members)} {expiringSoon.members === 1 ? "member" : "members"}
          </dd>
        </div>
      </dl>

      <div className={l.row}>
        <section className={l.card} aria-label="Points by month">
          <header className={l.head}>
            <div>
              <h3>Points by month</h3>
              <p>{expired > 0 ? "The last six months" : "None expired in these six months"}</p>
            </div>
            <div className={l.legend}>
              {series.map((s) => (
                <span key={s.key}>
                  <i className={s.tone} aria-hidden="true" />
                  {s.label}
                </span>
              ))}
            </div>
          </header>
          <div className={l.months}>
            {data.byMonth.map((m) => (
              <div key={m.month} className={l.month}>
                <div className={l.group}>
                  {series.map((s) =>
                    m[s.key] > 0 ? (
                      <span
                        key={s.key}
                        className={l.col}
                        role="img"
                        aria-label={`${s.label} ${formatPoints(m[s.key])} in ${monthLabel(m.month)}`}
                      >
                        <small aria-hidden="true">{barLabel(m[s.key])}</small>
                        <i className={s.tone} style={{ height: `${(m[s.key] / peak) * 100}%` }} />
                      </span>
                    ) : null,
                  )}
                </div>
                <span>{monthLabel(m.month)}</span>
              </div>
            ))}
          </div>
        </section>
        <section className={l.card} aria-label="Members by tier">
          <header className={l.head}>
            <div>
              <h3>Members by tier</h3>
              <p>Today</p>
            </div>
          </header>
          <Bars
            empty="No tiers yet."
            rows={data.byTier.map((row) => ({
              key: row.tier.id,
              label: row.tier.name,
              value: row.members,
              valueLabel: formatCount(row.members),
            }))}
          />
        </section>
      </div>

      <div className={l.row}>
        <section className={`${l.card} ${l.flush}`} aria-label="Tier moves">
          <header className={l.head}>
            <div>
              <h3>Tier moves</h3>
              <p>
                {formatCount(tierMovements.up)} up, {formatCount(tierMovements.down)} down
              </p>
            </div>
          </header>
          {tierMovements.items.length === 0 ? (
            <p className={l.note}>No member changed tier in these dates.</p>
          ) : (
            <div className={l.scroll}>
              <table className={l.table}>
                <thead>
                  <tr>
                    <th scope="col">Member</th>
                    <th scope="col">Move</th>
                    <th scope="col">Date</th>
                  </tr>
                </thead>
                <tbody>
                  {tierMovements.items.map((move) => (
                    <tr key={`${move.customerId}:${move.occurredAt}`}>
                      <td>
                        <Link href={`/customers/${move.customerId}`}>{move.customerName}</Link>
                      </td>
                      <td>
                        <span className={l.move}>
                          <TierBadge tier={move.from} />
                          <span aria-label={move.direction === "up" ? "up to" : "down to"} role="img">
                            →
                          </span>
                          <TierBadge tier={move.to} />
                        </span>
                        {/* A plain climb or drop needs no reason; one by hand or by a refund does. */}
                        {move.note || (move.reason !== "upgrade" && move.reason !== "downgrade") ? (
                          <span className={l.reason}>{move.note ?? TIER_CHANGE_LABELS[move.reason]}</span>
                        ) : null}
                      </td>
                      <td className={l.date}>{formatDayMonth(move.occurredAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        <section className={l.card} aria-label="Members and walk-ins">
          <header className={l.head}>
            <div>
              <h3>Members and walk-ins</h3>
              <p>Share of sales, then the average sale</p>
            </div>
          </header>
          {share != null ? (
            <div className={l.share}>
              <span>
                <i className={l.earned} aria-hidden="true" />
                Members {share}%
              </span>
              <span className={l.sub}>Walk-ins {100 - share}%</span>
              <i aria-hidden="true">
                <i style={{ width: `${share}%` }} />
              </i>
            </div>
          ) : null}
          <Bars
            empty="No sales in these dates."
            rows={data.basketByTier.map((row) => ({
              key: row.tier?.id ?? "walk-in",
              label: row.walkIn ? "Walk-ins" : (row.tier?.name ?? "No tier"),
              value: Number(row.average),
              valueLabel: formatMoney(row.average),
            }))}
          />
        </section>
      </div>

      <div className={l.row}>
        <section className={`${l.card} ${l.flush}`} aria-label="Points by branch">
          <header className={l.head}>
            <div>
              <h3>Points by branch</h3>
              <p>Earned and used in these {days} days</p>
            </div>
          </header>
          {data.byBranch.length === 0 ? (
            <p className={l.note}>No points earned or used in these dates.</p>
          ) : (
            <div className={l.scroll}>
              <table className={l.table}>
                <thead>
                  <tr>
                    <th scope="col">Branch</th>
                    <th scope="col" className={l.end}>Earned</th>
                    <th scope="col" className={l.end}>Used</th>
                  </tr>
                </thead>
                <tbody>
                  {data.byBranch.map((row) => (
                    <tr key={row.branch?.id ?? "none"}>
                      <td>{row.branch?.name ?? "No branch"}</td>
                      <td className={l.end}>{row.earned ? formatCount(row.earned) : "—"}</td>
                      <td className={l.end}>{row.used ? formatCount(row.used) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        <section className={l.card} aria-label={`Not back in ${lapsing.days} days`}>
          <header className={l.head}>
            <div>
              <h3>Not back in {lapsing.days} days</h3>
              <p>
                {lapsing.total
                  ? `${formatCount(lapsing.total)} ${lapsing.total === 1 ? "member" : "members"}, by the branch they last used`
                  : `No member has been away for ${lapsing.days} days`}
              </p>
            </div>
          </header>
          {lapsing.total > 0 ? (
            <>
              <Bars
                empty=""
                rows={lapsing.byBranch.map((row) => ({
                  key: row.branch?.id ?? "none",
                  label: row.branch?.name ?? "No branch",
                  value: row.members,
                  valueLabel: formatCount(row.members),
                }))}
              />
              <Link className={`pc-btn-outline ${l.follow}`} href={`/customers?loyalty=${LOYALTY_DIRECTORY_LAPSING}`}>
                See the {lapsing.total === 1 ? "member" : `${formatCount(lapsing.total)} members`}
              </Link>
            </>
          ) : null}
        </section>
      </div>
    </div>
  );
}
