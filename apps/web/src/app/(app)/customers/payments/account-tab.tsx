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
import { ActionButton, DataTable, StatusBadge, rowMenuColumn, type Column } from "@/components/ui";
import { saleHref } from "@/lib/sale-href";
import type { CustomerProfile } from "../types";
import { formatDate, formatMoney } from "../utils";
import recordCss from "../customers.module.css";
import { paymentsApi } from "./payments-api";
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

/** How the sales below turn into points, for a member; nothing to say for anyone else. */
function creditSalesNote(count: number, member: LoyaltyMemberSummary | null, whenPaid: boolean | null): string {
  const sales = `${count} ${count === 1 ? "sale" : "sales"}. Payments go to the oldest first`;
  if (!member || whenPaid === null) return `${sales}.`;
  return whenPaid
    ? `${sales}, and credit earns points once it is paid.`
    : `${sales}, and credit sales earn points when they are made.`;
}

/**
 * What the customer owes on credit and how close that is to their limit, the sales behind it, and
 * the payments they've made against it. Managers and the owner can reverse a payment taken by
 * mistake here; the page opens the other dialogs, since its header offers them too.
 */
export function AccountTab({
  customerId,
  account,
  member,
  creditEarnsWhenPaid,
  canReverse,
  version = 0,
  onTakePayment,
  onCreditSettings,
  onReversed,
}: {
  customerId: string;
  account: Account;
  member: LoyaltyMemberSummary | null;
  creditEarnsWhenPaid: boolean | null;
  canReverse: boolean;
  /** Bumped when a payment is taken on this page, to read the list again. */
  version?: number;
  /** Null hides the button: nothing owed, or not theirs to do. */
  onTakePayment: (() => void) | null;
  onCreditSettings: (() => void) | null;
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

  const owes = Number(account.owes) > 0;
  const room = account.creditAllowed ? creditRoom(account.owes, account.creditLimit) : null;
  const lastPayment = payments?.find((p) => !p.voidedAt);

  const saleColumns: Column<CreditSale>[] = [
    { key: "soldAt", header: "Date", width: "8rem", render: (s) => formatDate(s.soldAt) },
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
      width: "9rem",
      align: "right",
      render: (s) => <span className={recordCss.amount}>{formatMoney(s.creditAmount)}</span>,
    },
    {
      key: "paidAmount",
      header: "Paid",
      width: "9rem",
      align: "right",
      render: (s) =>
        Number(s.paidAmount ?? 0) > 0 ? <span className={recordCss.amount}>{formatMoney(s.paidAmount ?? "0")}</span> : "—",
    },
    {
      key: "unpaidAmount",
      header: "Left to pay",
      width: "9rem",
      align: "right",
      render: (s) =>
        Number(unpaidOf(s)) > 0 ? (
          <span className={recordCss.amount}>{formatMoney(unpaidOf(s))}</span>
        ) : (
          <StatusBadge status="paid" label="Paid" variant="success" />
        ),
    },
  ];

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
        const where = p.voidedAt ? `Reversed: ${p.voidReason ?? ""}` : `${p.branchName}, taken by ${p.takenBy}`;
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
            (p) => (p.voidedAt ? [] : [{ label: "Reverse payment", danger: true, onClick: () => setReversing(p) }]),
            (p) => p.paymentNo,
          ),
        ]
      : []),
  ];

  return (
    <>
      <div className={css.owed}>
        <div className={css.owedHead}>
          <div>
            <h3 className={recordCss.sectionTitle}>{owes ? `Owes ${formatMoney(account.owes)}` : "Owes nothing now"}</h3>
            <p className={recordCss.sectionSub}>
              {lastPayment
                ? `Last paid ${formatMoney(lastPayment.amount)} on ${formatDate(lastPayment.createdAt)}`
                : payments
                  ? "No payment yet"
                  : "\u00a0"}
            </p>
          </div>
          <div className={css.owedActions}>
            {onCreditSettings ? (
              <ActionButton variant="secondary" onClick={onCreditSettings}>
                Credit settings
              </ActionButton>
            ) : null}
            {onTakePayment ? <ActionButton onClick={onTakePayment}>Take a payment</ActionButton> : null}
          </div>
        </div>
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
        ) : account.creditAllowed === undefined ? null : (
          <p className={css.note}>Credit: {creditLine(account)}</p>
        )}
      </div>

      <div className={recordCss.sectionHead}>
        <div>
          <h3 className={recordCss.sectionTitle}>Sales on credit</h3>
          {account.creditSales.length > 0 ? (
            <p className={recordCss.sectionSub}>
              {creditSalesNote(account.creditSaleCount, member, creditEarnsWhenPaid)}
              {account.creditSaleCount > account.creditSales.length
                ? ` The latest ${account.creditSales.length} are listed.`
                : ""}
            </p>
          ) : null}
        </div>
      </div>
      <div className={recordCss.flushTable}>
        <DataTable
          variant="list"
          minTableWidth="680px"
          columns={saleColumns}
          data={account.creditSales}
          rowKey={(s) => s.id}
          pageSize={TABLE_PAGE_SIZE}
          fixedLayout
          compact
          emptyIcon={<IconReceipt size={24} />}
          emptyTitle="No sales on credit"
        />
      </div>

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
