"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  DISPLAY_LOCALE,
  type LoyaltyLedgerItem,
  type LoyaltyLedgerPage,
  type LoyaltyMemberSummary,
  type LoyaltyTierChangeItem,
  type LoyaltyTierView,
} from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { IconChevronRight } from "@/components/icons";
import { DataTable, type Column } from "@/components/ui";
import { saleHref } from "@/lib/sale-href";
import { formatDate, formatMoney } from "../utils";
import { loyaltyApi } from "./loyalty-api";
import { LEDGER_KIND_LABELS, TIER_CHANGE_LABELS, formatPoints, signedPoints } from "./loyalty-display";
import { MemberPerks } from "./member-perks";
import { TierBadge } from "./tier-badge";
import recordCss from "../customers.module.css";
import css from "./loyalty.module.css";

const LEDGER_PAGE_SIZE = 10;
const TIER_PAGE_SIZE = 5;

/** What a tier asks for, in whole rupees: "At LKR 200,000 and 6 visits". */
export function tierThreshold(tier: Pick<LoyaltyTierView, "qualifyingSpend" | "minVisits">): string {
  const spend = `LKR ${Number(tier.qualifyingSpend).toLocaleString(DISPLAY_LOCALE)}`;
  return tier.minVisits > 0 ? `At ${spend} and ${tier.minVisits} ${tier.minVisits === 1 ? "visit" : "visits"}` : `At ${spend}`;
}

/**
 * Where the member stands on the pharmacy's tiers: the ones behind them with the day they got
 * there, theirs, and what each one ahead asks for.
 */
export function tierSteps(
  tiers: LoyaltyTierView[],
  member: LoyaltyMemberSummary,
  history: LoyaltyTierChangeItem[],
): { tier: LoyaltyTierView; reached: boolean; caption: string }[] {
  const rank = member.tier?.rank ?? -1;
  return [...tiers]
    .sort((a, b) => a.rank - b.rank)
    .map((tier) => {
      if (tier.rank > rank) return { tier, reached: false, caption: tierThreshold(tier) };
      if (tier.rank === rank && member.tierSince) {
        return { tier, reached: true, caption: `Since ${formatDate(member.tierSince)}` };
      }
      // History is newest first, so this is the latest time they moved to it.
      const move = history.find((item) => item.to?.id === tier.id);
      if (move) {
        return {
          tier,
          reached: true,
          caption: `${move.reason === "enrolled" ? "Joined" : "Reached"} ${formatDate(move.occurredAt)}`,
        };
      }
      return { tier, reached: true, caption: "Passed" };
    });
}

/** Points and tier history in one place: they are two views of the same membership. */
export function RewardsTab({
  customerId,
  member,
  tiers,
  seesSpend,
  version,
}: {
  customerId: string;
  /** Active or left: a member who left keeps their history. */
  member: LoyaltyMemberSummary;
  tiers: LoyaltyTierView[];
  seesSpend: boolean;
  /** Bumped when points or the tier change on this page, to read both lists again. */
  version: number;
}) {
  const [history, setHistory] = useState<LoyaltyTierChangeItem[] | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [ledger, setLedger] = useState<LoyaltyLedgerPage | null>(null);
  const [ledgerError, setLedgerError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setHistoryError(null);
    loyaltyApi
      .tierHistory(customerId)
      .then((res) => live && setHistory(res.items))
      .catch((err: unknown) => {
        if (live) setHistoryError(err instanceof Error ? err.message : "Couldn't load the tier history");
      });
    return () => {
      live = false;
    };
  }, [customerId, version]);

  useEffect(() => {
    let live = true;
    setLedgerError(null);
    loyaltyApi
      .ledger(customerId, page, LEDGER_PAGE_SIZE)
      .then((res) => live && setLedger(res))
      .catch((err: unknown) => {
        if (live) setLedgerError(err instanceof Error ? err.message : "Couldn't load the points");
      });
    return () => {
      live = false;
    };
  }, [customerId, page, version]);

  const active = member.status === "active";
  return (
    <>
      {active ? <MemberPerks member={member} tiers={tiers} /> : null}
      <section className={recordCss.box}>
        <div className={recordCss.sectionHead}>
          <div>
            <h3 className={recordCss.sectionTitle}>Tier</h3>
            {active && seesSpend ? (
              <p className={recordCss.sectionSub}>
                {formatMoney(member.qualifyingSpend)} spent and {member.qualifyingVisits}{" "}
                {member.qualifyingVisits === 1 ? "visit" : "visits"} in the last 12 months
              </p>
            ) : null}
          </div>
        </div>
        {active && tiers.length > 0 ? (
          <ol className={css.steps} aria-label="Tiers">
            {tierSteps(tiers, member, history ?? []).map(({ tier, reached, caption }) => (
              <li
                key={tier.id}
                className={reached ? css.stepReached : css.step}
                aria-current={tier.rank === member.tier?.rank ? "step" : undefined}
              >
                <TierBadge tier={tier} />
                <span className={css.note}>{caption}</span>
              </li>
            ))}
          </ol>
        ) : null}
        {historyError ? <Alert variant="error">{historyError}</Alert> : null}
        {historyError && !history ? null : (
          <div className={recordCss.flushTable}>
            <DataTable
              variant="list"
              minTableWidth="600px"
              columns={TIER_COLUMNS}
              data={history ?? []}
              rowKey={(item) => item.id}
              loading={history === null}
              pageSize={TIER_PAGE_SIZE}
              fixedLayout
              compact
              emptyTitle="No tier changes yet"
            />
          </div>
        )}
      </section>

      <section className={recordCss.box}>
        <div className={recordCss.sectionHead}>
          <div>
            <h3 className={recordCss.sectionTitle}>Points</h3>
            {active ? (
              <p className={recordCss.sectionSub}>
                {formatPoints(member.pointsBalance)} now, worth {formatMoney(member.pointsValue)}
              </p>
            ) : null}
          </div>
        </div>
        {ledgerError ? <Alert variant="error">{ledgerError}</Alert> : null}
        {ledgerError && !ledger ? null : (
          <div className={recordCss.flushTable}>
            <DataTable
              variant="list"
              minTableWidth="680px"
              columns={LEDGER_COLUMNS}
              data={ledger?.items ?? []}
              rowKey={(r) => r.id}
              loading={ledger === null}
              page={page}
              pageSize={LEDGER_PAGE_SIZE}
              total={ledger?.total ?? 0}
              onPageChange={setPage}
              fixedLayout
              compact
              emptyTitle="No points yet"
              emptyDescription="Points show here as they buy, use them or have them adjusted."
            />
          </div>
        )}
      </section>
    </>
  );
}

const TIER_COLUMNS: Column<LoyaltyTierChangeItem>[] = [
  { key: "date", header: "Date", width: "8rem", render: (item) => formatDate(item.occurredAt) },
  {
    key: "change",
    header: "Tier change",
    render: (item) => (
      <span className={css.tierChange}>
        {item.from ? (
          <>
            <TierBadge tier={item.from} />
            <IconChevronRight size={14} aria-label="to" aria-hidden={false} role="img" />
          </>
        ) : null}
        {item.to ? <TierBadge tier={item.to} /> : <span>No tier</span>}
      </span>
    ),
  },
  {
    key: "why",
    header: "Because of",
    width: "20rem",
    render: (item) => {
      const detail = [item.note, item.actor ? `By ${item.actor.fullName}` : null].filter(Boolean).join(" · ");
      return (
        <span className={recordCss.cellStack}>
          <span>
            {TIER_CHANGE_LABELS[item.reason]}
            {item.sale ? (
              <>
                {" · "}
                <Link href={saleHref(item.sale.id)} className={recordCss.recordLink}>
                  {item.sale.invoiceNo}
                </Link>
              </>
            ) : null}
          </span>
          {detail ? (
            <span className={recordCss.cellSub} title={detail}>
              {detail}
            </span>
          ) : null}
        </span>
      );
    },
  },
];

const LEDGER_COLUMNS: Column<LoyaltyLedgerItem>[] = [
  { key: "date", header: "Date", width: "8rem", render: (r) => formatDate(r.occurredAt) },
  {
    key: "what",
    header: "What",
    render: (r) => (
      <span className={recordCss.cellStack}>
        <span>
          {LEDGER_KIND_LABELS[r.kind]}
          {r.sale ? (
            <>
              {" · "}
              <Link href={saleHref(r.sale.id)} className={recordCss.recordLink}>
                {r.sale.invoiceNo}
              </Link>
            </>
          ) : null}
        </span>
        {r.reason ? (
          <span className={recordCss.cellSub} title={r.reason}>
            {r.reason}
          </span>
        ) : null}
      </span>
    ),
  },
  {
    key: "where",
    header: "Branch and staff",
    width: "12rem",
    render: (r) => {
      const [main, sub] = [r.branch?.name, r.actor?.fullName].filter(Boolean);
      if (!main) return "—";
      return (
        <span className={recordCss.cellStack}>
          <span title={main}>{main}</span>
          {sub ? <span className={recordCss.cellSub}>{sub}</span> : null}
        </span>
      );
    },
  },
  {
    key: "points",
    header: "Points",
    width: "6rem",
    align: "right",
    render: (r) => <span className={r.points < 0 ? css.minus : css.plus}>{signedPoints(r.points)}</span>,
  },
  {
    key: "expires",
    header: "Expires",
    width: "8rem",
    render: (r) => (r.expiresAt && r.points > 0 ? formatDate(r.expiresAt) : "—"),
  },
];
