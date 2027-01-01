"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  CUSTOMER_PAYMENT_METHOD_LABELS,
  type CustomerPaymentView,
  type LoyaltyMemberSummary,
} from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { IconReceipt, IconWallet } from "@/components/icons";
import { DataTable, StatusBadge, rowMenuColumn, type Column } from "@/components/ui";
import { saleHref } from "@/lib/sale-href";
import type { CustomerProfile } from "../types";
import { formatDate, formatMoney } from "../utils";
import recordCss from "../customers.module.css";
import { paymentsApi } from "./payments-api";
import { DebtAge } from "./debt-age";
import { creditRoom } from "./payments-display";
import { ReversePaymentDialog } from "./reverse-payment-dialog";
import css from "./payments.module.css";

type Account = NonNullable<CustomerProfile["account"]>;
type CreditSale = Account["creditSales"][number];

const TABLE_PAGE_SIZE = 10;

/** A sale's unpaid credit, from the API's figure or, on an older API, all of its credit. */
const unpaidOf = (sale: CreditSale) => sale.unpaidAmount ?? sale.creditAmount;

/** Credit on, off, or on with a limit, in a few words. */
export function creditLine(account: Pick<Account, "creditAllowed" | "creditLimit">): string {
  if (account.creditAllowed === undefined) return "—";
  if (!account.creditAllowed) return "Not allowed";
  return account.creditLimit ? `Up to ${formatMoney(account.creditLimit)}` : "Allowed, no limit";
}

/** How payments and points work on credit sales, above the list of them. */
export function creditSalesNote(member: LoyaltyMemberSummary | null, whenPaid: boolean | null): string {
  const order = "Payments go to the oldest first unless staff choose";
  if (!member || whenPaid === null) return `${order}.`;
  return whenPaid
    ? `${order}. Credit earns points once it is paid.`
    : `${order}. Credit sales earn points when they are made.`;
}

/** The sales with something left to pay, oldest first. */
export function unpaidCreditSales(account: Account): CreditSale[] {
  return account.creditSales
    .filter((sale) => Number(unpaidOf(sale)) > 0)
    .sort((a, b) => a.soldAt.localeCompare(b.soldAt));
}

/** How many sales are unpaid in all; the profile may list only the latest. */
export function unpaidCount(account: Account): number {
  return account.unpaidByAge
    ? Object.values(account.unpaidByAge).reduce((n, band) => n + band.sales, 0)
    : unpaidCreditSales(account).length;
}

const SALE_COLUMNS: Column<CreditSale>[] = [
  { key: "soldAt", header: "Date", width: "7rem", render: (s) => formatDate(s.soldAt) },
  {
    key: "invoiceNo",
    header: "Receipt",
    render: (s) => (
      <span className={recordCss.cellStack}>
        {s.kind === "opening" ? (
          // What they owed before PharmaCeylon: there is no sale to open.
          <span className={recordCss.cellMain}>{s.invoiceNo}</span>
        ) : (
          <Link href={saleHref(s.id)} className={recordCss.recordLink}>
            {s.invoiceNo}
          </Link>
        )}
        <span className={recordCss.cellSub}>{s.branch.name}</span>
      </span>
    ),
  },
  {
    key: "creditAmount",
    header: "On credit",
    width: "7.75rem",
    align: "right",
    render: (s) => <span className={recordCss.amount}>{formatMoney(s.creditAmount)}</span>,
  },
  {
    key: "paidAmount",
    header: "Paid",
    width: "7.25rem",
    align: "right",
    render: (s) =>
      Number(s.paidAmount ?? 0) > 0 ? (
        <span className={recordCss.amount}>{formatMoney(s.paidAmount ?? "0")}</span>
      ) : (
        "—"
      ),
  },
  {
    key: "unpaidAmount",
    header: "Left to pay",
    width: "7.75rem",
    align: "right",
    render: (s) =>
      Number(unpaidOf(s)) > 0 ? (
        <span className={recordCss.amount}>{formatMoney(unpaidOf(s))}</span>
      ) : (
        <StatusBadge status="paid" label="Paid" variant="success" />
      ),
  },
];

/** Sales put on credit, with what was paid on each and what is left. */
export function CreditSalesTable({
  sales,
  emptyTitle = "No sales on credit",
}: {
  sales: CreditSale[];
  emptyTitle?: string;
}) {
  return (
    <div className={recordCss.flushTable}>
      <DataTable
        variant="list"
        minTableWidth="660px"
        columns={SALE_COLUMNS}
        data={sales}
        rowKey={(s) => s.id}
        pageSize={TABLE_PAGE_SIZE}
        fixedLayout
        compact
        emptyIcon={<IconReceipt size={24} />}
        emptyTitle={emptyTitle}
      />
    </div>
  );
}

/**
 * A customer's credit in one box: the terms and the last payment, how old the debt is, how close it
 * is to their limit, and the way to the sales behind it. What they owe is in the figures above it.
 */
export function CreditSummary({
  account,
  lastPayment = account.lastPayment,
  onChange,
  onUnpaid,
}: {
  account: Account;
  /** Undefined while it isn't known. */
  lastPayment?: { amount: string; paidAt: string } | null;
  /** Opens the credit settings, for those who may change them. */
  onChange?: (() => void) | null;
  /** Lists the unpaid sales. */
  onUnpaid: () => void;
}) {
  const owes = Number(account.owes) > 0;
  const room = account.creditAllowed ? creditRoom(account.owes, account.creditLimit) : null;
  const unpaid = unpaidCount(account);
  const terms = account.creditAllowed === undefined ? null : creditLine(account);
  const paid = lastPayment
    ? `Last paid ${formatMoney(lastPayment.amount)} on ${formatDate(lastPayment.paidAt)}`
    : lastPayment === null && (owes || account.creditSaleCount > 0)
      ? "No payment yet"
      : null;
  return (
    <section className={recordCss.box} aria-label="Credit">
      <div className={recordCss.sectionHead}>
        <div>
          <h3 className={recordCss.sectionTitle}>Credit</h3>
          <p className={recordCss.sectionSub}>
            {[terms, owes ? null : "Owes nothing now", paid].filter(Boolean).join(" · ")}
          </p>
        </div>
        {onChange ? (
          <button
            type="button"
            className={recordCss.textButton}
            onClick={onChange}
            aria-label="Change credit settings"
          >
            Change
          </button>
        ) : null}
      </div>
      {(owes && account.unpaidByAge) || room ? (
        <div className={css.owed}>
          {owes && account.unpaidByAge ? <DebtAge ages={account.unpaidByAge} /> : null}
          {room ? (
            <>
              <div
                className={css.limitTrack}
                role="progressbar"
                aria-label="Credit used"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={room.percent}
              >
                <div
                  className={room.over ? css.limitOver : room.close ? css.limitClose : css.limitFill}
                  style={{ width: `${room.percent}%` }}
                />
              </div>
              <div className={css.limitLine}>
                <span className={room.over ? css.overText : room.close ? css.closeText : undefined}>
                  {room.over
                    ? `${formatMoney(room.amount)} over the limit`
                    : room.close
                      ? `Close to the limit: ${formatMoney(room.amount)} left`
                      : `${formatMoney(room.amount)} left`}
                </span>
                <span>Limit {formatMoney(account.creditLimit ?? "0")}</span>
              </div>
            </>
          ) : null}
        </div>
      ) : null}
      {unpaid > 0 ? (
        <div className={recordCss.boxFoot}>
          <button type="button" className={recordCss.textButton} onClick={onUnpaid}>
            {unpaid === 1 ? "See the unpaid sale" : `See the ${unpaid} unpaid sales`}
          </button>
        </div>
      ) : null}
    </section>
  );
}

/**
 * A customer's credit and the payments they've made against it, on the Overview tab. Managers and
 * the owner can reverse a payment taken by mistake here; taking one is on the page around it.
 */
export function CreditSection({
  customerId,
  account,
  canReverse,
  version = 0,
  onChange,
  onUnpaid,
  onReversed,
}: {
  customerId: string;
  account: Account;
  canReverse: boolean;
  /** Bumped when a payment is taken on this page, to read the list again. */
  version?: number;
  onChange?: (() => void) | null;
  onUnpaid: () => void;
  /** A payment was reversed: what they owe changed. */
  onReversed: (paymentNo: string) => void;
}) {
  const [payments, setPayments] = useState<CustomerPaymentView[] | null>(null);
  const [paymentsError, setPaymentsError] = useState<string | null>(null);
  const [reversing, setReversing] = useState<CustomerPaymentView | null>(null);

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
  }, [loadPayments, version]);

  const newest = payments?.find((p) => !p.voidedAt);
  // Someone who never bought on credit has no payments to list.
  const showPayments = account.creditSaleCount > 0 || (payments?.length ?? 0) > 0;

  const paymentColumns: Column<CustomerPaymentView>[] = [
    {
      key: "createdAt",
      header: "Date",
      width: "8rem",
      render: (p) => (
        <span className={recordCss.cellStack}>
          <span>{formatDate(p.createdAt)}</span>
          <span className={recordCss.cellSub}>{p.paymentNo}</span>
        </span>
      ),
    },
    {
      key: "allocations",
      header: "Paid towards",
      render: (p) => {
        const towards = p.allocations.map((a) => a.invoiceNo).join(", ");
        const where = p.voidedAt
          ? `Reversed: ${p.voidReason ?? ""}`
          : `${p.branchName}, taken by ${p.takenBy}`;
        return (
          <span className={recordCss.cellStack}>
            <span className={recordCss.cellOneLine} title={towards}>
              {towards}
            </span>
            <span className={recordCss.cellSub} title={where}>
              {where}
            </span>
          </span>
        );
      },
    },
    {
      key: "method",
      header: "Paid by",
      width: "9rem",
      render: (p) => (
        <span className={recordCss.cellStack}>
          <span>{CUSTOMER_PAYMENT_METHOD_LABELS[p.method] ?? p.method}</span>
          {p.reference ? <span className={recordCss.cellSub}>{p.reference}</span> : null}
        </span>
      ),
    },
    {
      key: "amount",
      header: "Amount",
      width: "9rem",
      align: "right",
      render: (p) =>
        p.voidedAt ? (
          <StatusBadge status="reversed" label="Reversed" variant="muted" />
        ) : (
          <span className={recordCss.amount}>{formatMoney(p.amount)}</span>
        ),
    },
    ...(canReverse
      ? [
          rowMenuColumn<CustomerPaymentView>(
            (p) =>
              p.voidedAt ? [] : [{ label: "Reverse payment", danger: true, onClick: () => setReversing(p) }],
            (p) => p.paymentNo,
          ),
        ]
      : []),
  ];

  return (
    <>
      <CreditSummary
        account={account}
        lastPayment={
          payments ? (newest ? { amount: newest.amount, paidAt: newest.createdAt } : null) : account.lastPayment
        }
        onChange={onChange}
        onUnpaid={onUnpaid}
      />

      {showPayments ? (
        <section className={recordCss.box}>
          <div className={recordCss.sectionHead}>
            <h3 className={recordCss.sectionTitle}>Payments</h3>
          </div>
          {paymentsError ? <Alert variant="error">{paymentsError}</Alert> : null}
          {paymentsError && !payments ? null : (
            <div className={recordCss.flushTable}>
              <DataTable
                variant="list"
                minTableWidth="680px"
                columns={paymentColumns}
                data={payments ?? []}
                rowKey={(p) => p.id}
                loading={payments === null}
                pageSize={TABLE_PAGE_SIZE}
                fixedLayout
                compact
                emptyIcon={<IconWallet size={24} />}
                emptyTitle="No payments yet"
                emptyDescription="Payments taken here or at a counter show in this list."
              />
            </div>
          )}
        </section>
      ) : null}

      <ReversePaymentDialog
        customerId={customerId}
        payment={reversing}
        onClose={() => setReversing(null)}
        onDone={() => {
          const paymentNo = reversing?.paymentNo;
          setReversing(null);
          void loadPayments();
          if (paymentNo) onReversed(paymentNo);
        }}
      />
    </>
  );
}
