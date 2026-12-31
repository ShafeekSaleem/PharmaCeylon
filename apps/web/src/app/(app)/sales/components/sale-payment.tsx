"use client";

import { formatMoney } from "@/lib/money";
import { PAYMENT_METHOD_LABELS } from "../constants";
import { rowDisplayStatus } from "../sale-row-display";
import type { SaleDetail } from "../types";
import { formatDateTime } from "../utils";
import css from "../sales.module.css";

type Payment = SaleDetail["payments"][number];

const cents = (value: string) => Math.round(Number(value) * 100);
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/** What a sale's payments come to, in cents. Credit is kept apart: it is owed, not paid. */
export type SalePaymentSummary = {
  change: number;
  refunded: number;
  /** Money taken for the sale, less change and what was refunded as money. */
  paid: number;
  /** Put on the customer's credit, less what a refund took off it. */
  credit: number;
  /** False for a sale imported without its payment: then nothing is said about what was paid. */
  recorded: boolean;
};

export function summarizeSalePayment(
  sale: Pick<SaleDetail, "payments" | "refunds" | "changeDue" | "amountPaid">,
): SalePaymentSummary {
  const amounts = (rows: Payment[]) => sum(rows.map((row) => cents(row.amount)));
  const taken = sale.payments.filter((row) => Number(row.amount) > 0);
  const onCredit = taken.filter((row) => row.method === "credit");
  const creditBack = -amounts(
    sale.payments.filter((row) => row.method === "credit" && Number(row.amount) < 0),
  );
  const change = cents(sale.changeDue);
  const refunded = sum(sale.refunds.map((refund) => cents(refund.amount)));
  // Old sales can hold a paid amount with no payment line under it.
  const received = taken.length > 0 ? amounts(taken) : cents(sale.amountPaid);
  const credit = amounts(onCredit);
  return {
    change,
    refunded,
    // Never below nothing: a refund of credit whose payment line is missing took no money back.
    paid: Math.max(0, received - credit - change - (refunded - creditBack)),
    credit: credit - creditBack,
    recorded: received > 0,
  };
}

function paymentName(payment: Payment): string {
  const method = PAYMENT_METHOD_LABELS[payment.method] ?? payment.method;
  return Number(payment.amount) < 0 ? `Refund to ${method.toLowerCase()}` : method;
}

/** "20 Oct 2026, 09:30 · AUTH4411"; a refund names its return ("POS refund RET-…" at the counter). */
function paymentNote(payment: Payment): string {
  const reference = payment.reference?.replace(/^POS refund /, "");
  return reference
    ? `${formatDateTime(payment.createdAt)} · ${reference}`
    : formatDateTime(payment.createdAt);
}

/** One movement of money: a payment taken, the change given, or a refund paid back. */
function Movement({ name, note, amount }: { name: string; note?: string; amount: number }) {
  const back = amount < 0;
  return (
    <li className={css.itemRow}>
      <div className={css.itemMain}>
        <span className={css.itemName}>{name}</span>
        {note ? <span className={css.cellSub}>{note}</span> : null}
      </div>
      <span className={css.itemAmount}>
        {back ? "− " : ""}
        {formatMoney(Math.abs(amount) / 100)}
      </span>
    </li>
  );
}

function Row({ label, value, strong = false }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className={strong ? css.totalsGrand : css.totalsRow}>
      <span>{label}</span>
      <span className={css.amount}>
        {value < 0 ? "− " : ""}
        {formatMoney(Math.abs(value) / 100)}
      </span>
    </div>
  );
}

/**
 * How the sale was paid, under its items and total: the money in the order it moved, then where
 * that leaves the sale (paid, on credit, or still owed).
 */
export function SalePayment({ sale }: { sale: SaleDetail }) {
  const { change, refunded, paid, credit, recorded } = summarizeSalePayment(sale);
  const status = rowDisplayStatus(sale);
  const voided = status === "voided";
  const cardFailed = status === "payment_issue";
  const taken = sale.payments.filter((payment) => Number(payment.amount) > 0);
  const paidBack = sale.payments.filter((payment) => Number(payment.amount) < 0);
  // A refund whose payment line is missing still has to show, or the lines wouldn't add up.
  const refundedUnlisted = refunded + sum(paidBack.map((payment) => cents(payment.amount)));
  const hasCredit = taken.some((payment) => payment.method === "credit");
  const owed = hasCredit ? (sale.credit ?? null) : null;
  const line = (payment: Payment) => (
    <Movement
      key={payment.id}
      name={paymentName(payment)}
      note={paymentNote(payment)}
      amount={cents(payment.amount)}
    />
  );

  return (
    <section className={css.paymentSection} aria-label="Payment">
      <h3 className={css.panelHeading}>Payment</h3>
      {voided ? (
        <p className={css.panelNote} role="note">
          This sale was voided, so it no longer counts as paid. Activity shows who voided it.
        </p>
      ) : null}
      {cardFailed ? (
        <p className={css.heldNote} role="note">
          The card payment for this sale did not go through. It is waiting for a manager.
        </p>
      ) : null}
      {taken.length === 0 ? (
        <p className={css.panelNote}>No payment line is recorded for this sale.</p>
      ) : null}

      {taken.length > 0 || refunded > 0 ? (
        <ul className={css.itemList}>
          {taken.map(line)}
          {change > 0 ? <Movement name="Change given" amount={-change} /> : null}
          {paidBack.map(line)}
          {refundedUnlisted > 0 ? <Movement name="Refunded" amount={-refundedUnlisted} /> : null}
        </ul>
      ) : null}

      {voided || !recorded ? null : (
        <div className={css.totals}>
          {paid !== 0 || !hasCredit ? (
            <Row
              label={
                cardFailed ? "Recorded at the counter" : refunded > 0 ? "Paid after refunds" : "Paid"
              }
              value={paid}
              strong={!hasCredit}
            />
          ) : null}
          {hasCredit && !owed ? <Row label="On credit" value={credit} strong /> : null}
          {/* Until the customer pays some back, what is on credit is what is owed: said once. */}
          {owed && cents(owed.paidBack) > 0 ? (
            <>
              <Row label="On credit" value={credit} />
              <Row label="Paid back since" value={-cents(owed.paidBack)} />
            </>
          ) : null}
          {owed ? <Row label="Still owed" value={cents(owed.owed)} strong /> : null}
        </div>
      )}
    </section>
  );
}
