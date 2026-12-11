"use client";

import { useEffect, useMemo, useState } from "react";
import { DISPLAY_LOCALE, type LoyaltyReport } from "@pharmaceylon/shared";
import { IconClock, IconTag, IconUsers } from "@/components/icons";
import { StatCard, StatGrid } from "@/components/ui/stat-card";
import { formatCompactMoney, formatMoney } from "@/lib/money";
import { TierBadge } from "../../customers/loyalty/tier-badge";
import { TIER_CHANGE_LABELS, formatCount, formatPoints, memberSharePercent } from "../../customers/loyalty/loyalty-display";
import { BarRows, type BarRow } from "../components/bar-rows";
import { fetchLoyaltyReport } from "../lib/fetchers";
import type { ExportPayload, OnExportData } from "../lib/types";
import css from "../reports.module.css";
import l from "./loyalty-report.module.css";

type Props = { days: number; onExportData: OnExportData };

const MONTH = new Intl.DateTimeFormat(DISPLAY_LOCALE, { month: "short", timeZone: "UTC" });

/** "Dec" for "2026-12". */
export function monthLabel(key: string) {
  return MONTH.format(new Date(`${key}-01T00:00:00Z`));
}

/**
 * C1 #397 phase 6: Reports › Loyalty. Who the members are by tier, points earned, used and expired
 * by month, tier moves, members' share of sales and basket by tier, points by branch, and members
 * who have stopped coming. The whole pharmacy: points belong to the member, not a branch.
 */
export function LoyaltyReportSection({ days, onExportData }: Props) {
  const [data, setData] = useState<LoyaltyReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchLoyaltyReport(days)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "The loyalty report didn't load.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [days]);

  useEffect(() => {
    if (!data) {
      onExportData(null);
      return;
    }
    const payload: ExportPayload = {
      filename: `loyalty-${days}d.csv`,
      headers: ["Month", "Points earned", "Points used", "Points expired"],
      rows: data.byMonth.map((m) => [m.month, m.earned, m.used, m.expired]),
    };
    onExportData(payload);
    return () => onExportData(null);
  }, [data, days, onExportData]);

  const tierRows: BarRow[] = useMemo(
    () =>
      (data?.byTier ?? []).map((row) => ({
        key: row.tier.id,
        label: row.tier.name,
        value: row.members,
        valueLabel: formatCount(row.members),
      })),
    [data],
  );
  const basketRows: BarRow[] = useMemo(
    () =>
      (data?.basketByTier ?? []).map((row) => ({
        key: row.tier?.id ?? "walk-in",
        label: row.walkIn ? "Walk-ins" : (row.tier?.name ?? "No tier"),
        sublabel: `${formatCount(row.sales)} ${row.sales === 1 ? "sale" : "sales"}`,
        value: Number(row.average),
        valueLabel: formatMoney(row.average),
      })),
    [data],
  );
  const lapsingRows: BarRow[] = useMemo(
    () =>
      (data?.lapsing.byBranch ?? []).map((row) => ({
        key: row.branch?.id ?? "none",
        label: row.branch?.name ?? "No branch",
        value: row.members,
        valueLabel: formatCount(row.members),
      })),
    [data],
  );
  const branchRows: BarRow[] = useMemo(
    () =>
      (data?.byBranch ?? []).map((row) => ({
        key: row.branch?.id ?? "none",
        label: row.branch?.name ?? "No branch",
        sublabel: `${formatPoints(row.used)} used`,
        value: row.earned,
        valueLabel: `${formatPoints(row.earned)} earned`,
      })),
    [data],
  );

  if (error) return <div className={css.errorState}>{error}</div>;

  const dash = loading || !data;
  const share = data ? memberSharePercent(data.salesShare) : null;
  const peak = Math.max(1, ...(data?.byMonth ?? []).flatMap((m) => [m.earned, m.used, m.expired]));
  const lastMonth = data?.byMonth.at(-1);

  return (
    <div>
      <StatGrid columns={4} dense className={css.heroGrid}>
        <StatCard size="sm" showMenu={false}
          title="Members"
          value={dash ? "…" : formatCount(data.members.active)}
          subtitle={dash ? "Customers in rewards" : `${data.members.left ? `${formatCount(data.members.left)} left in this range` : "Customers in rewards"}`}
          icon={<IconUsers size={16} />}
          iconTone="primary"
        />
        <StatCard size="sm" showMenu={false}
          title="New Members"
          value={dash ? "…" : formatCount(data.members.joined)}
          subtitle={`Joined in the last ${days} days`}
          icon={<IconUsers size={16} />}
          iconTone="success"
        />
        <StatCard size="sm" showMenu={false}
          title="Points Owed"
          value={dash ? "…" : formatMoney(data.outstanding.value)}
          subtitle={dash ? "What members could spend" : `${formatPoints(data.outstanding.points)} not yet spent`}
          icon={<IconTag size={16} />}
          iconTone="warning"
        />
        <StatCard size="sm" showMenu={false}
          title="Member Share of Sales"
          value={dash ? "…" : share == null ? "—" : `${share}%`}
          subtitle={
            dash
              ? "Sales to members"
              : `${formatCompactMoney(data.salesShare.memberSales)} of ${formatCompactMoney(data.salesShare.allSales)}`
          }
          icon={<IconClock size={16} />}
          iconTone="primary"
        />
      </StatGrid>

      <div className={`${css.grid2} ${css.firstRow}`}>
        <div className={css.card}>
          <div className={css.cardhead}>
            <div>
              <h3>Points by Month</h3>
              <p>Earned, used and expired, the last six months.</p>
            </div>
          </div>
          <div className={l.legend}>
            <span><i className={l.earned} />Earned</span>
            <span><i className={l.used} />Used</span>
            <span><i className={l.expired} />Expired</span>
          </div>
          <div className={l.cols} role="img" aria-label="Points earned, used and expired by month">
            {(data?.byMonth ?? []).map((m) => (
              <div key={m.month} className={l.group}>
                <i className={l.earned} style={{ height: `${(m.earned / peak) * 100}%` }} title={`Earned ${formatPoints(m.earned)}`} />
                <i className={l.used} style={{ height: `${(m.used / peak) * 100}%` }} title={`Used ${formatPoints(m.used)}`} />
                <i className={l.expired} style={{ height: `${(m.expired / peak) * 100}%` }} title={`Expired ${formatPoints(m.expired)}`} />
              </div>
            ))}
          </div>
          <div className={l.labels}>
            {(data?.byMonth ?? []).map((m) => (
              <span key={m.month}>{monthLabel(m.month)}</span>
            ))}
          </div>
          {lastMonth && (
            <p className={l.note}>
              {monthLabel(lastMonth.month)} so far: {formatPoints(lastMonth.earned)} earned, {formatPoints(lastMonth.used)} used,{" "}
              {formatPoints(lastMonth.expired)} expired.
            </p>
          )}
        </div>
        <div className={css.card}>
          <div className={css.cardhead}>
            <div>
              <h3>Members by Tier</h3>
              <p>Today, counting a tier the owner set by hand.</p>
            </div>
          </div>
          <BarRows rows={tierRows} compact />
        </div>
      </div>

      <div className={`${css.grid2} ${css.firstRow}`}>
        <div className={css.card}>
          <div className={css.cardhead}>
            <div>
              <h3>Tier Moves</h3>
              <p>
                {dash
                  ? "Up and down in this range."
                  : `${data.tierMovements.up} up, ${data.tierMovements.down} down in this range.`}
              </p>
            </div>
          </div>
          {data && data.tierMovements.items.length === 0 ? (
            <p className={l.note}>No member changed tier in this range.</p>
          ) : (
            <table className={l.moves}>
              <tbody>
                {(data?.tierMovements.items ?? []).map((move) => (
                  <tr key={`${move.customerId}:${move.occurredAt}`}>
                    <td>{move.customerName}</td>
                    <td>
                      <TierBadge tier={move.from} />{" "}
                      <span className={move.direction === "up" ? l.up : l.down} aria-label={move.direction === "up" ? "up to" : "down to"}>
                        {move.direction === "up" ? "▲" : "▼"}
                      </span>{" "}
                      <TierBadge tier={move.to} />
                    </td>
                    <td className={l.sub}>{move.note ?? TIER_CHANGE_LABELS[move.reason]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className={css.card}>
          <div className={css.cardhead}>
            <div>
              <h3>Members and Walk-ins</h3>
              <p>Share of sales, and the average sale by tier.</p>
            </div>
          </div>
          {share != null && (
            <div className={l.share} role="img" aria-label={`Members ${share}%, walk-ins ${100 - share}%`}>
              {share > 0 && <span className={l.shareMembers} style={{ width: `${share}%` }}>Members {share}%</span>}
              {share < 100 && <span className={l.shareWalkIns} style={{ width: `${100 - share}%` }}>Walk-ins {100 - share}%</span>}
            </div>
          )}
          <BarRows rows={basketRows} compact />
        </div>
      </div>

      <div className={`${css.grid2} ${css.firstRow}`}>
        <div className={css.card}>
          <div className={css.cardhead}>
            <div>
              <h3>Lapsing Members</h3>
              <p>
                {dash
                  ? "No sale in 90 days, by branch."
                  : `${formatCount(data.lapsing.total)} with no sale in ${data.lapsing.days} days, by the branch they last used.`}
              </p>
            </div>
          </div>
          <BarRows rows={lapsingRows} danger compact />
        </div>
        <div className={css.card}>
          <div className={css.cardhead}>
            <div>
              <h3>Points by Branch</h3>
              <p>Earned and used at each branch in this range.</p>
            </div>
          </div>
          <BarRows rows={branchRows} compact />
        </div>
      </div>
    </div>
  );
}
