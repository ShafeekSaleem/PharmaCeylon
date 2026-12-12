"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CUSTOMER_PAYMENT_METHOD_LABELS,
  type CustomerPaymentView,
  type LoyaltyMemberSummary,
} from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { ActionButton, DataTable, StatusBadge, rowMenuColumn, type Column } from "@/components/ui";
import type { CustomerProfile } from "../types";
import { formatDate, formatMoney } from "../utils";
import customersCss from "../customers.module.css";
import css from "../[id]/profile.module.css";
import { CreditSettingsDialog } from "./credit-settings-dialog";
import { paymentsApi } from "./payments-api";
import { ReversePaymentDialog } from "./reverse-payment-dialog";
import { TakePaymentDialog, type PaymentSale } from "./take-payment-dialog";

type Account = NonNullable<CustomerProfile["account"]>;
type CreditSale = Account["creditSales"][number];

/** A sale's unpaid credit, from the API's figure or, on an older API, all of its credit. */
const unpaidOf = (sale: CreditSale) => sale.unpaidAmount ?? sale.creditAmount;

/** Credit on, off, or on with a limit, in a few words for the Account tab. */
export function creditLine(account: Pick<Account, "creditAllowed" | "creditLimit">): string {
  if (account.creditAllowed === undefined) return "—";
  if (!account.creditAllowed) return "Not allowed";
  return account.creditLimit ? `Up to ${formatMoney(account.creditLimit)}` : "Allowed, no limit";
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className={customersCss.stat}>
      <span className={customersCss.statLabel}>{label}</span>
      <span className={customersCss.statValue}>{value}</span>
      {sub ? <span className={css.statSub}>{sub}</span> : null}
    </div>
  );
}

/**
 * What the customer owes on credit, the sales behind it, and the payments they've made against it.
 * Staff who may take payments can record one here; managers and the owner can reverse one taken
 * by mistake and set whether the customer may buy on credit, and up to how much.
 */
export function AccountTab({
  customerId,
  customerName,
  account,
  member,
  creditEarnsWhenPaid,
  canCollect,
  canReverse,
  canManageCredit,
  onChanged,
}: {
  customerId: string;
  customerName: string;
  account: Account;
  member: LoyaltyMemberSummary | null;
  creditEarnsWhenPaid: boolean | null;
  canCollect: boolean;
  canReverse: boolean;
  canManageCredit: boolean;
  /** Something changed what they owe or their credit settings: reload the profile. */
  onChanged: () => void;
}) {
  const [payments, setPayments] = useState<CustomerPaymentView[] | null>(null);
  const [paymentsError, setPaymentsError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"take" | "credit" | null>(null);
  const [reversing, setReversing] = useState<CustomerPaymentView | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadPayments = useCallback(async () => {
    setPaymentsError(null);
    try {
      setPayments(await paymentsApi.list(customerId));
    } catch (err) {
      setPaymentsError(err instanceof Error ? err.message : "Couldn't load the payments");
    }
  }, [customerId]);

  useEffect(() => {
    void loadPayments();
  }, [loadPayments]);

  const owes = Number(account.owes) > 0;
  const unpaid: PaymentSale[] = account.creditSales
    .filter((sale) => Number(unpaidOf(sale)) > 0)
    .map((sale) => ({ id: sale.id, invoiceNo: sale.invoiceNo, soldAt: sale.soldAt, unpaidAmount: unpaidOf(sale) }))
    .sort((a, b) => a.soldAt.localeCompare(b.soldAt));
  const lastPayment = payments?.find((p) => !p.voidedAt);

  const saleColumns: Column<CreditSale>[] = [
    { key: "soldAt", header: "Date", width: "8rem", render: (s) => formatDate(s.soldAt) },
    {
      key: "invoiceNo",
      header: "Invoice",
      render: (s) => (
        <span className={css.cellStack}>
          <span>{s.invoiceNo}</span>
          <span className={css.cellSub}>{s.branch.name}</span>
        </span>
      ),
    },
    { key: "creditAmount", header: "On credit", width: "8rem", align: "right", render: (s) => formatMoney(s.creditAmount) },
    { key: "paidAmount", header: "Paid", width: "8rem", align: "right", render: (s) => formatMoney(s.paidAmount ?? "0") },
    {
      key: "unpaidAmount",
      header: "Left to pay",
      width: "8rem",
      align: "right",
      render: (s) =>
        Number(unpaidOf(s)) > 0 ? formatMoney(unpaidOf(s)) : <StatusBadge status="paid" label="Paid" variant="success" />,
    },
  ];

  const paymentColumns: Column<CustomerPaymentView>[] = [
    {
      key: "createdAt",
      header: "Date",
      width: "8rem",
      render: (p) => (
        <span className={css.cellStack}>
          <span>{formatDate(p.createdAt)}</span>
          <span className={css.cellSub}>{p.paymentNo}</span>
        </span>
      ),
    },
    {
      key: "allocations",
      header: "Paid towards",
      render: (p) => (
        <span className={css.cellStack}>
          <span>{p.allocations.map((a) => a.invoiceNo).join(", ")}</span>
          <span className={css.cellSub}>
            {p.voidedAt ? `Reversed: ${p.voidReason ?? ""}` : `${p.branchName}, taken by ${p.takenBy}`}
          </span>
        </span>
      ),
    },
    {
      key: "method",
      header: "Paid by",
      width: "9rem",
      render: (p) => (
        <span className={css.cellStack}>
          <span>{CUSTOMER_PAYMENT_METHOD_LABELS[p.method] ?? p.method}</span>
          {p.reference ? <span className={css.cellSub}>{p.reference}</span> : null}
        </span>
      ),
    },
    {
      key: "amount",
      header: "Amount",
      width: "9rem",
      align: "right",
      render: (p) => (p.voidedAt ? <StatusBadge status="reversed" label="Reversed" variant="muted" /> : formatMoney(p.amount)),
    },
    ...(canReverse
      ? [
          rowMenuColumn<CustomerPaymentView>(
            (p) => (p.voidedAt ? [] : [{ label: "Reverse payment", danger: true, onClick: () => setReversing(p) }]),
            (p) => p.paymentNo,
          ),
        ]
      : []),
  ];

  return (
    <div className={css.overview}>
      {notice ? <Alert variant="success">{notice}</Alert> : null}
      <div className={customersCss.statRow}>
        <Stat label="Owed on credit" value={formatMoney(account.owes)} sub={owes ? undefined : "Nothing owed now"} />
        <Stat label="Credit" value={creditLine(account)} />
        <Stat
          label="Last payment"
          value={lastPayment ? formatMoney(lastPayment.amount) : "—"}
          sub={lastPayment ? `On ${formatDate(lastPayment.createdAt)}` : undefined}
        />
      </div>

      {canCollect || canManageCredit ? (
        <div className={css.actions}>
          {canCollect && owes ? <ActionButton onClick={() => setDialog("take")}>Take a payment</ActionButton> : null}
          {canManageCredit && account.creditAllowed !== undefined ? (
            <ActionButton variant="secondary" onClick={() => setDialog("credit")}>
              Credit settings
            </ActionButton>
          ) : null}
        </div>
      ) : null}

      {member && creditEarnsWhenPaid !== null ? (
        <p className={css.overviewNote}>
          {creditEarnsWhenPaid
            ? "Points on credit sales: the part of a sale put on credit earns points once it is paid, and the points come off again if that payment is reversed."
            : "Points on credit sales: credit sales earn points when they are made, like any other sale."}
        </p>
      ) : null}

      <h3 className={css.subhead}>Sales on credit</h3>
      {account.creditSales.length > 0 ? (
        <>
          {account.creditSaleCount > account.creditSales.length ? (
            <p className={css.cellSub}>
              The latest {account.creditSales.length} of {account.creditSaleCount}. Payments still go to the oldest unpaid sales first.
            </p>
          ) : null}
          <DataTable columns={saleColumns} data={account.creditSales} rowKey={(s) => s.id} fixedLayout />
        </>
      ) : (
        <p className={css.cellSub}>No sales on credit.</p>
      )}

      <h3 className={css.subhead}>Payments</h3>
      {paymentsError ? <Alert variant="error">{paymentsError}</Alert> : null}
      {payments && payments.length > 0 ? (
        <DataTable columns={paymentColumns} data={payments} rowKey={(p) => p.id} fixedLayout />
      ) : payments ? (
        <p className={css.cellSub}>No payments yet.</p>
      ) : null}

      <TakePaymentDialog
        open={dialog === "take"}
        customerId={customerId}
        customerName={customerName}
        owes={account.owes}
        sales={unpaid}
        onClose={() => setDialog(null)}
        onDone={(result) => {
          setDialog(null);
          setNotice(
            result.replayed
              ? `That payment was already recorded as ${result.payment.paymentNo}.`
              : `Recorded ${formatMoney(result.payment.amount)} as ${result.payment.paymentNo}. They now owe ${formatMoney(result.owes)}.`,
          );
          void loadPayments();
          onChanged();
        }}
      />
      <ReversePaymentDialog
        customerId={customerId}
        payment={reversing}
        onClose={() => setReversing(null)}
        onDone={() => {
          setNotice(reversing ? `Reversed ${reversing.paymentNo}.` : null);
          setReversing(null);
          void loadPayments();
          onChanged();
        }}
      />
      <CreditSettingsDialog
        open={dialog === "credit"}
        customerId={customerId}
        customerName={customerName}
        creditAllowed={account.creditAllowed ?? false}
        creditLimit={account.creditLimit ?? null}
        owes={account.owes}
        onClose={() => setDialog(null)}
        onDone={() => {
          setDialog(null);
          setNotice("Saved the credit settings.");
          onChanged();
        }}
      />
    </div>
  );
}
