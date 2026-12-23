"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Alert } from "@/components/alert";
import { IconX } from "@/components/icons";
import { DataTable, type Column } from "@/components/ui";
import { formatMoney } from "@/lib/money";
import {
  fetchCollectedMoneyByPaymentId,
  fetchIncidentNoteByRecordId,
  fetchNeedsLook,
  fetchPaymentRecoveryByAttemptId,
} from "../services/sales-api";
import type {
  CollectedMoneyRow,
  NeedsLookItem,
  NeedsLookKind,
  PaymentRecoveryRow,
  SaleIncidentNoteRow,
} from "../types";
import { DASH } from "../utils";
import { SUPPORT_HELD_REASON_LABELS } from "../support-labels";
import {
  CollectedMoneyFacts,
  IncidentNoteFacts,
  PaymentRecoveryFacts,
} from "./needs-look-facts";
import { RefundReview } from "./refund-review";
import css from "../sales.module.css";

const KIND: Record<
  NeedsLookKind,
  { title: string; action: string; tone: "warning" | "danger" | "muted" }
> = {
  refund: {
    title: "Refund over the counter limit",
    action: "Review",
    tone: "warning",
  },
  payment_recovery: {
    title: "Card payment did not go through",
    action: "Look",
    tone: "danger",
  },
  collected_money: {
    title: "Card money with no sale",
    action: "Match",
    tone: "danger",
  },
  incident_note: { title: "Incident note", action: "Read", tone: "muted" },
};

/**
 * The row's detail line is shared with Daily work, which shows held-reason codes as they are
 * ("card_not_used"). Spell those as words; the panel gives the full explanation.
 */
export function needsLookDetail(detail: string | null | undefined): string {
  if (!detail) return DASH;
  return detail
    .split(" · ")
    .map((part) =>
      SUPPORT_HELD_REASON_LABELS[part] ? part.charAt(0).toUpperCase() + part.slice(1).replaceAll("_", " ") : part,
    )
    .join(" · ");
}

export function needsLookTitle(
  item: Pick<NeedsLookItem, "kind" | "status">,
): string {
  if (item.kind === "incident_note" && item.status === "held")
    return "Held incident note";
  return KIND[item.kind].title;
}

/** "25 min", "1 h 10 min", "3 days": how long the record has waited. */
export function waitingFor(
  createdAt: string,
  now: number = Date.now(),
): string {
  const minutes = Math.max(
    0,
    Math.floor((now - Date.parse(createdAt)) / 60_000),
  );
  if (!Number.isFinite(minutes)) return DASH;
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24)
    return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "1 day" : `${days} days`;
}

/**
 * Old links (Daily work, notifications, bookmarks) named a queue page and a record:
 * `?view=pending-approvals&request=…`. They now open the record in the Needs a look tab.
 */
export function needsLookItemFromLegacy(
  params: URLSearchParams,
): string | null {
  const view = params.get("view");
  const pick = (key: string, prefix: string) => {
    const id = params.get(key);
    return id ? `${prefix}:${id}` : null;
  };
  if (view === "pending-approvals") return pick("request", "refund");
  if (view === "payment-recovery") return pick("attemptId", "payment_recovery");
  if (view === "unresolved-money") return pick("paymentId", "collected_money");
  if (view === "incident-notes") return pick("recordId", "incident");
  // `/sales?request=<id>` from web notifications and mobile approvals.
  if (!view) return pick("request", "refund");
  return null;
}

export function useNeedsLook(
  enabled: boolean,
  branchId: string | null,
  allBranches = false,
) {
  const [items, setItems] = useState<NeedsLookItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  const reload = useCallback(() => {
    if (!enabled) return;
    const mine = ++requestId.current;
    setLoading(true);
    setError(null);
    fetchNeedsLook(allBranches)
      .then((page) => {
        if (mine !== requestId.current) return;
        setItems(page.items);
        setTotal(page.total);
      })
      .catch((err) => {
        if (mine !== requestId.current) return;
        setItems([]);
        setTotal(0);
        setError(
          err instanceof Error
            ? err.message
            : "Couldn't load what needs a look",
        );
      })
      .finally(() => {
        if (mine === requestId.current) setLoading(false);
      });
  }, [enabled, allBranches]);

  useEffect(() => {
    reload();
  }, [reload, branchId]);

  // Records clear at the counter or in Daily work: re-read when someone comes back to the tab.
  useEffect(() => {
    if (!enabled) return;
    window.addEventListener("focus", reload);
    return () => window.removeEventListener("focus", reload);
  }, [enabled, reload]);

  return { items, total, loading, error, reload };
}

type TableProps = {
  items: NeedsLookItem[];
  total: number;
  loading: boolean;
  error: string | null;
  selectedId: string | null;
  narrow: boolean;
  /** Under All branches: names each row's branch. */
  branchNames?: ReadonlyMap<string, string>;
  onSelect: (id: string) => void;
};

/** The Needs a look tab: one row per record, refunds then oldest first, as Daily work. */
export function NeedsLookTable({
  items,
  total,
  loading,
  error,
  selectedId,
  narrow,
  branchNames,
  onSelect,
}: TableProps) {
  const what: Column<NeedsLookItem> = {
    key: "what",
    header: "What needs a look",
    render: (item) => (
      <div className={css.lookWhat}>
        <span
          className={`${css.lookDot} ${css[`lookDot_${KIND[item.kind].tone}`]}`}
          aria-hidden
        />
        <div className={css.lookText}>
          <span className={css.lookTitle}>{needsLookTitle(item)}</span>
          <span className={css.cellSub}>
            {branchNames?.has(item.branchId)
              ? `${branchNames.get(item.branchId)} · `
              : ""}
            {needsLookDetail(item.detail)}
          </span>
        </div>
      </div>
    ),
  };
  const waiting: Column<NeedsLookItem> = {
    key: "waiting",
    header: "Waiting",
    width: narrow ? "6.5rem" : "8rem",
    render: (item) => (
      <span className={css.cellSub}>{waitingFor(item.createdAt)}</span>
    ),
  };
  const columns: Column<NeedsLookItem>[] = narrow
    ? [what, waiting]
    : [
        what,
        {
          key: "sale",
          header: "Sale",
          width: "12rem",
          render: (item) =>
            item.sale ? (
              <Link
                href={`/sales/${item.sale.id}`}
                className={css.receiptLink}
                onClick={(event) => event.stopPropagation()}
              >
                {item.sale.invoiceNo ?? "Open sale"}
              </Link>
            ) : (
              <span className={css.cellSub}>
                {item.kind === "collected_money" ? "No receipt" : DASH}
              </span>
            ),
        },
        {
          key: "amount",
          header: "Amount",
          align: "right",
          width: "9rem",
          render: (item) =>
            item.amount === null ? (
              DASH
            ) : (
              <strong>{formatMoney(item.amount)}</strong>
            ),
        },
        waiting,
        {
          key: "action",
          header: <span className="pc-sr-only">Open</span>,
          mobileLabel: "",
          align: "right",
          width: "6.5rem",
          render: (item) => (
            <button
              type="button"
              className={css.lookButton}
              onClick={(event) => {
                event.stopPropagation();
                onSelect(item.id);
              }}
            >
              {KIND[item.kind].action}
            </button>
          ),
        },
      ];

  return (
    <>
      <p className={css.lookIntro}>
        The same items as Daily work. Clear one here and it clears there.
        Refunds first, then oldest.
        {total > items.length
          ? ` Showing ${items.length} of ${total}.`
          : ""}
      </p>
      {error ? <Alert variant="error">{error}</Alert> : null}
      <div className={css.tableStage}>
        <DataTable
          variant="list"
          minTableWidth={narrow ? "420px" : "760px"}
          columns={columns}
          data={items}
          rowKey={(item) => item.id}
          loading={loading}
          onRowClick={(item) => onSelect(item.id)}
          rowClassName={(item) =>
            item.id === selectedId ? css.rowSelected : undefined
          }
          fixedLayout
          emptyTitle="All clear"
          emptyDescription="Nothing needs a look. Refunds over the counter limit, card payments that didn't go through and notes from the counter show here."
        />
      </div>
    </>
  );
}

type DetailsProps = {
  itemId: string;
  /** The row from the list, when it is there; a link can name a record the list has dropped. */
  item: NeedsLookItem | undefined;
  branchId: string | null;
  onClose: () => void;
  onDecided: () => void;
};

const RECORD_TITLES: Record<Exclude<NeedsLookKind, "refund">, string> = {
  payment_recovery: "Card payment did not go through",
  collected_money: "Card money with no sale",
  incident_note: "Incident note",
};

/** The panel beside the list: the refund to approve, or what the counter sent. */
export function NeedsLookDetails({
  itemId,
  item,
  branchId,
  onClose,
  onDecided,
}: DetailsProps) {
  const split = itemId.indexOf(":");
  const prefix = itemId.slice(0, split);
  const reference = itemId.slice(split + 1);
  if (prefix === "refund") {
    const refundBranch = item?.branchId ?? branchId;
    if (!refundBranch) return null;
    return (
      <RefundReview
        key={reference}
        requestId={reference}
        branchId={refundBranch}
        onClose={onClose}
        onDecided={onDecided}
      />
    );
  }
  const kind: Exclude<NeedsLookKind, "refund"> | null =
    prefix === "payment_recovery"
      ? "payment_recovery"
      : prefix === "collected_money"
        ? "collected_money"
        : prefix === "incident"
          ? "incident_note"
          : null;
  if (!kind || !reference) return null;
  return (
    <CounterRecord
      key={itemId}
      kind={kind}
      reference={reference}
      branchId={item?.branchId ?? branchId}
      onClose={onClose}
    />
  );
}

type CounterRecordRow =
  | { kind: "payment_recovery"; row: PaymentRecoveryRow }
  | { kind: "collected_money"; row: CollectedMoneyRow }
  | { kind: "incident_note"; row: SaleIncidentNoteRow };

function CounterRecord({
  kind,
  reference,
  branchId,
  onClose,
}: {
  kind: Exclude<NeedsLookKind, "refund">;
  reference: string;
  branchId: string | null;
  onClose: () => void;
}) {
  const [record, setRecord] = useState<CounterRecordRow | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setRecord(null);
    setError(null);
    const load: Promise<CounterRecordRow> =
      kind === "payment_recovery"
        ? fetchPaymentRecoveryByAttemptId(reference, branchId).then((row) => ({
            kind,
            row,
          }))
        : kind === "collected_money"
          ? fetchCollectedMoneyByPaymentId(reference, branchId).then((row) => ({
              kind,
              row,
            }))
          : fetchIncidentNoteByRecordId(reference, branchId).then((row) => ({
              kind,
              row,
            }));
    load
      .then((next) => {
        if (!cancelled) setRecord(next);
      })
      .catch((err) => {
        if (!cancelled)
          setError(
            err instanceof Error ? err.message : "Couldn't load this record",
          );
      });
    return () => {
      cancelled = true;
    };
  }, [kind, reference, branchId]);

  const title =
    record?.kind === "incident_note" && record.row.status === "held"
      ? "Held incident note"
      : RECORD_TITLES[kind];

  return (
    <section
      className={`${css.saleDetails} ${css.saleDetailsPanel}`}
      aria-label={title}
    >
      <header className={css.saleDetailsHead}>
        <div className={css.saleDetailsTitleRow}>
          <h2 className={css.saleDetailsTitle}>{title}</h2>
          <span className={css.spacer} />
          <button
            type="button"
            className={css.iconButton}
            aria-label="Close details"
            onClick={onClose}
          >
            <IconX size={18} />
          </button>
        </div>
        <p className={css.saleDetailsMeta}>Sent from the counter</p>
      </header>
      <div className={css.saleDetailsBody}>
        {error ? <Alert variant="error">{error}</Alert> : null}
        {!record && !error ? (
          <p className={css.notice} role="status">
            Loading…
          </p>
        ) : null}
        {record?.kind === "payment_recovery" ? (
          <PaymentRecoveryFacts row={record.row} />
        ) : null}
        {record?.kind === "collected_money" ? (
          <CollectedMoneyFacts row={record.row} />
        ) : null}
        {record?.kind === "incident_note" ? (
          <IncidentNoteFacts row={record.row} />
        ) : null}
        {record ? (
          <p className={css.panelNote} role="note">
            {record.kind === "incident_note"
              ? "Read-only for now: it clears once the note is reviewed, and actions from the web come later."
              : "Read-only for now: it clears when the counter sends the missing record, and actions from the web come later."}
          </p>
        ) : null}
      </div>
    </section>
  );
}
