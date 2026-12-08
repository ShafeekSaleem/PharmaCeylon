"use client";

import Link from "next/link";
import { DISPLAY_LOCALE } from "@pharmaceylon/shared";
import type { SalesQueueCounts } from "../hooks/use-sales-queue-counts";
import { salesViewHref, type SalesWorkspaceView } from "../sales-views";
import css from "../sales.module.css";

type Card = {
  view: SalesWorkspaceView;
  count: number | null;
  title: string;
  hint: (n: number) => string;
  go: string;
  /** Red when anything waits; otherwise amber. */
  late?: boolean;
};

/**
 * The Sales "Needs action" strip from the UI1 Phase 5 board: one card per queue the person
 * may open, with its count. It replaces the tab row; each card opens its queue.
 */
export function SalesNeedsAction({
  counts,
  mayApprove,
  mayManage,
  view,
}: {
  counts: SalesQueueCounts;
  mayApprove: boolean;
  mayManage: boolean;
  view: SalesWorkspaceView | "history";
}) {
  const cards: Card[] = [
    ...(mayApprove
      ? [
          {
            view: "pending-approvals" as const,
            count: counts.refundApprovals,
            title: "Refunds to approve",
            hint: (n: number) => (n ? "Over the counter refund limit" : "Nothing waiting"),
            go: "Review",
          },
        ]
      : []),
    ...(mayManage
      ? [
          {
            view: "payment-recovery" as const,
            count: counts.paymentRecovery,
            title: "Payments to recover",
            hint: (n: number) => (n ? "Card payments that did not go through" : "Every card payment went through"),
            go: "Recover",
            late: true,
          },
          {
            view: "unresolved-money" as const,
            count: counts.collectedMoney,
            title: "Money not matched",
            hint: (n: number) => (n ? "Money taken that no finished sale explains" : "Every payment is matched to a sale"),
            go: "Match",
            late: true,
          },
          {
            view: "incident-notes" as const,
            count: counts.incidentNotes,
            title: "Incident notes",
            hint: (n: number) => (n ? "Written by staff at the counter" : "No open notes"),
            go: "Read",
          },
        ]
      : []),
  ];
  if (cards.length === 0) return null;

  return (
    <section className={css.needsAction} aria-label="Needs action">
      {cards.map((card) => {
        const n = card.count ?? 0;
        const tone = n === 0 ? css.needsCardQuiet : card.late ? css.needsCardLate : "";
        return (
          <Link
            key={card.view}
            href={salesViewHref(card.view)}
            className={`${css.needsCard} ${tone}`}
            aria-current={view === card.view ? "page" : undefined}
          >
            <span className={css.needsCount}>
              {card.count === null ? "–" : card.count.toLocaleString(DISPLAY_LOCALE)}
            </span>
            <span className={css.needsText}>
              <span className={css.needsTitle}>{card.title}</span>
              <span className={css.needsHint}>{card.hint(n)}</span>
            </span>
            {n > 0 ? <span className={css.needsGo}>{card.go}</span> : null}
          </Link>
        );
      })}
    </section>
  );
}
