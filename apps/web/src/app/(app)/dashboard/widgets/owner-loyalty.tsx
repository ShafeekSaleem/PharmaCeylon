"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { LOYALTY_DIRECTORY_LAPSING, type LoyaltyReport } from "@pharmaceylon/shared";
import { usePermissions } from "@/lib/permissions";
import { IconUsers } from "@/components/icons";
import { formatMoney } from "@/lib/money";
import { formatCount, formatPoints, memberSharePercent } from "../../customers/loyalty/loyalty-display";
import { fetchLoyaltyReport } from "../../reports/lib/fetchers";
import { DashboardPanel } from "../components/dashboard-panel";
import { loyaltyInsights } from "../lib/card-insights";
import type { DashboardData } from "../hooks/use-dashboard-data";
import css from "../dashboard.module.css";
import w from "./owner-loyalty.module.css";

const LOYALTY_DAYS = 30;

type Loaded = { report: LoyaltyReport | null };

/**
 * C1 #397 phase 6: the rewards programme at a glance for the owner and managers. Members and new
 * joiners in the last 30 days, points still owed, members' share of sales, members who have gone
 * quiet and points about to expire, with the full Reports › Rewards one tap away.
 */
export function OwnerLoyaltyWidget({ data }: { data: DashboardData }) {
  const { permissionKeys } = usePermissions();
  const canView = permissionKeys.includes("reports.view") || permissionKeys.includes("loyalty.configure");
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    if (!canView) return;
    let cancelled = false;
    fetchLoyaltyReport(LOYALTY_DAYS)
      .catch(() => null)
      .then((report) => {
        if (!cancelled) setLoaded({ report });
      });
    return () => {
      cancelled = true;
    };
  }, [data.lastUpdatedAt, canView]);

  if (!canView) return null;
  const report = loaded?.report ?? null;
  const share = report ? memberSharePercent(report.salesShare) : null;

  return (
    <DashboardPanel
      title="Rewards"
      subtitle={`Last ${LOYALTY_DAYS} days`}
      icon={<IconUsers size={15} />}
      footerHref="/reports?category=loyalty&report=loyalty"
      footerLabel="Open report"
      compact
      insights={report ? loyaltyInsights(report) : []}
    >
      {!loaded ? (
        <p className={css.emptyState}>Loading the rewards figures…</p>
      ) : !report ? (
        <p className={css.emptyState}>The rewards figures couldn’t load right now.</p>
      ) : (
        <dl className={w.list}>
          <div>
            <dt>Members</dt>
            <dd>
              {formatCount(report.members.active)}
              <span className={w.sub}>
                {report.members.joined ? `+${formatCount(report.members.joined)} joined` : "None joined"}
              </span>
            </dd>
          </div>
          <div>
            <dt>Points owed</dt>
            <dd>
              {formatMoney(report.outstanding.value)}
              <span className={w.sub}>{formatPoints(report.outstanding.points)}</span>
            </dd>
          </div>
          <div>
            <dt>Members&apos; share of sales</dt>
            <dd>{share == null ? "—" : `${share}%`}</dd>
          </div>
          <div>
            <dt>Points expiring in {report.expiringSoon.days} days</dt>
            <dd className={report.expiringSoon.points ? w.warn : undefined}>
              {report.expiringSoon.points ? (
                <>
                  {formatPoints(report.expiringSoon.points)}
                  <span className={w.sub}>
                    {formatCount(report.expiringSoon.members)} {report.expiringSoon.members === 1 ? "member" : "members"}
                  </span>
                </>
              ) : (
                "None"
              )}
            </dd>
          </div>
          <div>
            <dt>Not back in {report.lapsing.days} days</dt>
            <dd>
              {report.lapsing.total ? (
                <>
                  {formatCount(report.lapsing.total)}
                  <span className={w.sub}>{report.lapsing.total === 1 ? "member" : "members"}</span>
                  <Link className={w.follow} href={`/customers?loyalty=${LOYALTY_DIRECTORY_LAPSING}`}>
                    See them
                  </Link>
                </>
              ) : (
                "None"
              )}
            </dd>
          </div>
        </dl>
      )}
    </DashboardPanel>
  );
}
