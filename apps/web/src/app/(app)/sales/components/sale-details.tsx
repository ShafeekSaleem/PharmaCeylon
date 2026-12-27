"use client";

import { useState } from "react";
import Link from "next/link";
import { Alert } from "@/components/alert";
import { IconPrinter } from "@/components/icons";
import { Modal, ModalButton, ModalFooter } from "@/components/ui";
import { formatMoney } from "@/lib/money";
import { PAYMENT_METHOD_LABELS } from "../constants";
import { saleDisplayStatusBadge } from "../sale-row-display";
import { saleTillLabel } from "../till-display";
import type { SaleDetail, SaleListRow } from "../types";
import {
  BUSINESS_TIME_ZONE,
  channelLabel,
  formatDateTime,
  formatExpiry,
  formatShiftDetail,
} from "../utils";
import { SaleActivity } from "./sale-activity";
import { SaleRefundPanel } from "./sale-refund-panel";
import css from "../sales.module.css";

export type SaleDetailsTab = "items" | "payments" | "returns" | "activity";

const TABS: { id: SaleDetailsTab; label: string }[] = [
  { id: "items", label: "Items" },
  { id: "payments", label: "Payments" },
  { id: "returns", label: "Returns" },
  { id: "activity", label: "Activity" },
];

function paymentLabel(payment: SaleDetail["payments"][number]): string {
  const method = PAYMENT_METHOD_LABELS[payment.method] ?? payment.method;
  return Number(payment.amount) < 0
    ? `Refund to ${method.toLowerCase()}`
    : method;
}

/** "Counter 2 · sold by Dinesh W. · Shift 215", whichever parts the sale has. */
export function saleWhereLine(sale: SaleDetail): string {
  const parts = [
    sale.register?.label ?? channelLabel(sale.channel),
    `sold by ${sale.seller.fullName}`,
  ];
  if (sale.shift) parts.push(`Shift ${sale.shift.shiftNumber}`);
  else {
    const till = saleTillLabel(sale);
    if (till) parts.push(till);
  }
  return parts.join(" · ");
}

/** Why an offline counter's sale isn't fully in yet, and where to sort it out. */
function OfflineNote({ sale }: { sale: SaleDetail }) {
  if (sale.offlineSyncState === "held") {
    return (
      <p className={css.heldNote} role="note">
        Sent from an offline counter. Its stock waits on an open stock case
        {sale.reconciliationCaseId ? (
          <>
            {" "}
            (
            <Link
              href={`/inventory/stock-cases?caseId=${encodeURIComponent(sale.reconciliationCaseId)}`}
            >
              open the case
            </Link>
            )
          </>
        ) : null}
        .
      </p>
    );
  }
  if (sale.offlineSyncState === "pending_stock_posting") {
    return (
      <p className={css.syncNote} role="note">
        Sent from an offline counter. Its stock is still being posted.
      </p>
    );
  }
  return null;
}

/** The number on the customer's paper receipt from an offline counter, when it isn't the sale's. */
function counterReceiptNumber(sale: SaleDetail): string | null {
  const number = sale.offlineReceipt?.receiptNumber;
  return number && number !== sale.invoiceNo ? number : null;
}

/** Items, Payments, Returns and Activity: the same in the sheet over the list and on the page. */
function SaleTabs({
  sale,
  idPrefix,
  bodyClassName,
  onChanged,
}: {
  sale: SaleDetail;
  idPrefix: string;
  bodyClassName: string;
  onChanged?: () => void;
}) {
  const [tab, setTab] = useState<SaleDetailsTab>("items");
  const refunded = sale.refunds.reduce(
    (sum, refund) => sum + Number(refund.amount),
    0,
  );
  const tabId = (id: SaleDetailsTab) => `${idPrefix}-tab-${id}`;

  return (
    <>
      <div className={css.detailTabs} role="tablist" aria-label="Sale details">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={tabId(item.id)}
            aria-selected={tab === item.id}
            aria-controls={`${tabId(item.id)}-panel`}
            className={css.detailTab}
            onClick={() => setTab(item.id)}
          >
            {item.label}
            {item.id === "returns" && sale.refunds.length > 0 ? (
              <span className={css.detailTabCount}>{sale.refunds.length}</span>
            ) : null}
          </button>
        ))}
      </div>

      <div
        className={bodyClassName}
        role="tabpanel"
        id={`${tabId(tab)}-panel`}
        aria-labelledby={tabId(tab)}
      >
        {tab === "items" ? (
          <>
            <ul className={css.itemList}>
              {sale.items.map((item) => (
                <li key={item.id} className={css.itemRow}>
                  <div className={css.itemMain}>
                    <span className={css.itemName}>{item.product.name}</span>
                    <span className={css.cellSub}>
                      {item.qty} × {formatMoney(item.unitPrice)}
                      {Number(item.discountAmount) > 0
                        ? ` · discount ${formatMoney(item.discountAmount)}`
                        : ""}
                      {item.unitCost !== null
                        ? ` · cost ${formatMoney(item.unitCost)} each`
                        : ""}
                    </span>
                    <span className={css.itemBatch}>
                      Batch {item.batch.batchNo} · expires{" "}
                      {formatExpiry(item.batch.expiryDate)}
                    </span>
                  </div>
                  <span className={css.itemAmount}>
                    {formatMoney(item.lineTotal)}
                  </span>
                </li>
              ))}
            </ul>
            <div className={css.totals}>
              <div className={css.totalsRow}>
                <span>Subtotal</span>
                <span className={css.amount}>{formatMoney(sale.subtotal)}</span>
              </div>
              {Number(sale.discountTotal) > 0 ? (
                <div className={css.totalsRow}>
                  <span>Discount</span>
                  <span className={css.amount}>
                    − {formatMoney(sale.discountTotal)}
                  </span>
                </div>
              ) : null}
              <div className={css.totalsRow}>
                <span>VAT</span>
                <span className={css.amount}>{formatMoney(sale.taxTotal)}</span>
              </div>
              <div className={css.totalsGrand}>
                <span>Total</span>
                <span className={css.amount}>
                  {formatMoney(sale.grandTotal)}
                </span>
              </div>
              {refunded > 0 ? (
                <div className={`${css.totalsRow} ${css.refundRow}`}>
                  <span>Refunded</span>
                  <span className={css.amount}>− {formatMoney(refunded)}</span>
                </div>
              ) : null}
            </div>
            <dl className={css.saleFacts}>
              <dt>Customer</dt>
              <dd>
                {sale.customer ? (
                  <>
                    <Link href={`/customers/${sale.customer.id}`}>
                      {sale.customer.fullName}
                    </Link>
                    {sale.customer.phone ? ` · ${sale.customer.phone}` : ""}
                  </>
                ) : (
                  "Walk-in customer"
                )}
              </dd>
              {sale.prescription ? (
                <>
                  <dt>Prescription</dt>
                  <dd className={css.rxFact}>
                    <Link
                      href={`/prescriptions?q=${encodeURIComponent(sale.prescription.rxNumber)}`}
                    >
                      Rx {sale.prescription.rxNumber}
                    </Link>
                    {` · ${sale.prescription.patientName} · Dr ${sale.prescription.doctorName}`}
                  </dd>
                </>
              ) : null}
              {sale.dispenser ? (
                <>
                  <dt>Dispensed by</dt>
                  <dd>{sale.dispenser.fullName}</dd>
                </>
              ) : null}
              {sale.costTotal !== null ? (
                <>
                  <dt>Cost of goods</dt>
                  <dd>{formatMoney(sale.costTotal)}</dd>
                </>
              ) : null}
              {sale.notes ? (
                <>
                  <dt>Note</dt>
                  <dd>{sale.notes}</dd>
                </>
              ) : null}
            </dl>
          </>
        ) : tab === "payments" ? (
          <>
            <ul className={css.itemList}>
              {sale.payments.map((payment) => (
                <li key={payment.id} className={css.itemRow}>
                  <div className={css.itemMain}>
                    <span className={css.itemName}>
                      {paymentLabel(payment)}
                    </span>
                    <span className={css.cellSub}>
                      {formatDateTime(payment.createdAt)}
                      {payment.reference ? ` · ${payment.reference}` : ""}
                    </span>
                  </div>
                  <span
                    className={`${css.itemAmount}${Number(payment.amount) < 0 ? ` ${css.refundRow}` : ""}`}
                  >
                    {formatMoney(payment.amount)}
                  </span>
                </li>
              ))}
            </ul>
            <div className={css.totals}>
              <div className={css.totalsRow}>
                <span>Paid</span>
                <span className={css.amount}>
                  {formatMoney(sale.amountPaid)}
                </span>
              </div>
              <div className={css.totalsRow}>
                <span>Change</span>
                <span className={css.amount}>
                  {formatMoney(sale.changeDue)}
                </span>
              </div>
            </div>
            {sale.offlineReceipt ? (
              <dl className={css.saleFacts}>
                <dt>Counter receipt</dt>
                <dd>{sale.offlineReceipt.receiptNumber}</dd>
                <dt>Recorded</dt>
                <dd>{formatDateTime(sale.offlineReceipt.recordedAt)}</dd>
                {sale.offlineReceipt.syncedAt ? (
                  <>
                    <dt>Reached the server</dt>
                    <dd>{formatDateTime(sale.offlineReceipt.syncedAt)}</dd>
                  </>
                ) : null}
              </dl>
            ) : null}
          </>
        ) : tab === "activity" ? (
          <SaleActivity saleId={sale.id} />
        ) : (
          <>
            {sale.refunds.length > 0 ? (
              <ul className={css.itemList}>
                {sale.refunds.map((refund) => (
                  <li key={refund.id} className={css.itemRow}>
                    <div className={css.itemMain}>
                      <span className={css.itemName}>
                        {refund.returnNumber}
                      </span>
                      <span className={css.cellSub}>
                        {formatDateTime(refund.createdAt)}
                      </span>
                    </div>
                    <span className={`${css.itemAmount} ${css.refundRow}`}>
                      − {formatMoney(refund.amount)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={css.cellSub}>
                Nothing has come back from this sale.
              </p>
            )}
            <SaleRefundPanel sale={sale} onChanged={onChanged} />
            <p className={css.cellSub}>
              Refunds are paid out and sales voided at a counter: scan this
              receipt on the desktop app&apos;s Returns page.
            </p>
          </>
        )}
      </div>
    </>
  );
}

type SaleDetailsProps = {
  sale: SaleDetail;
  onReceiptCopy: () => void;
  /** A refund was prepared, approved or cancelled: re-read the sale. */
  onChanged?: () => void;
};

/**
 * One sale on its own page, `/sales/[id]`, read-only (SH1 #530, board 3): what was sold from
 * which batch, how it was paid and whether anything came back. Refunds and voids happen at a
 * counter. `SaleSheet` shows the same over the list.
 */
export function SaleDetails({ sale, onReceiptCopy, onChanged }: SaleDetailsProps) {
  const counterReceipt = counterReceiptNumber(sale);
  return (
    <section className={css.saleDetails} aria-label={`Sale ${sale.invoiceNo}`}>
      <header className={css.saleDetailsHead}>
        <div className={css.saleDetailsTitleRow}>
          <h2 className={css.saleDetailsTitle}>{sale.invoiceNo}</h2>
          {saleDisplayStatusBadge(sale)}
        </div>
        {counterReceipt ? (
          <p className={css.saleDetailsMeta}>Counter receipt {counterReceipt}</p>
        ) : null}
        <p className={css.saleDetailsMeta}>
          {formatDateTime(sale.soldAt)} {BUSINESS_TIME_ZONE} ·{" "}
          {sale.branch.name}
        </p>
        <p
          className={css.saleDetailsMeta}
          title={sale.shift ? formatShiftDetail(sale.shift) : undefined}
        >
          {saleWhereLine(sale)}
        </p>
        <OfflineNote sale={sale} />
      </header>

      <SaleTabs
        sale={sale}
        idPrefix="sale-page"
        bodyClassName={css.saleDetailsBody}
        onChanged={onChanged}
      />

      <footer className={css.saleDetailsFoot}>
        <button
          type="button"
          className={css.primaryButton}
          onClick={onReceiptCopy}
        >
          <IconPrinter size={15} aria-hidden />
          Receipt copy
        </button>
      </footer>
    </section>
  );
}

type SaleSheetProps = {
  open: boolean;
  /** The list's row, which names the sale while its details load. */
  row: Pick<SaleListRow, "id" | "invoiceNo" | "soldAt" | "branch"> | null;
  /** The sale once it has loaded. */
  sale: SaleDetail | null;
  error: string | null;
  onClose: () => void;
  onReceiptCopy: () => void;
  onChanged?: () => void;
};

/**
 * One sale over the list it was opened from: the same sheet a product's stock opens in on
 * Inventory, so the list keeps its place underneath.
 */
export function SaleSheet({
  open,
  row,
  sale,
  error,
  onClose,
  onReceiptCopy,
  onChanged,
}: SaleSheetProps) {
  const named = sale ?? row;
  const counterReceipt = sale ? counterReceiptNumber(sale) : null;
  return (
    <Modal
      open={open}
      onClose={onClose}
      variant="sheet"
      size="lg"
      title={named?.invoiceNo ?? "Sale details"}
      description={
        named
          ? `${formatDateTime(named.soldAt)} ${BUSINESS_TIME_ZONE} · ${named.branch.name}`
          : undefined
      }
      footer={
        <ModalFooter
          links={named ? <Link href={`/sales/${named.id}`}>Open full page</Link> : undefined}
        >
          {sale ? (
            <ModalButton onClick={onReceiptCopy}>
              <IconPrinter size={15} aria-hidden />
              Receipt copy
            </ModalButton>
          ) : null}
          <ModalButton variant="primary" onClick={onClose}>
            Done
          </ModalButton>
        </ModalFooter>
      }
    >
      {error ? <Alert variant="error">{error}</Alert> : null}
      {!sale && !error ? (
        <p className={css.sheetPending} role="status">
          Loading sale…
        </p>
      ) : null}
      {sale ? (
        <>
          <div className={css.sheetHead}>
            {saleDisplayStatusBadge(sale)}
            <span
              className={css.sheetHeadMeta}
              title={sale.shift ? formatShiftDetail(sale.shift) : undefined}
            >
              {saleWhereLine(sale)}
            </span>
          </div>
          {counterReceipt ? (
            <p className={css.saleDetailsMeta}>Counter receipt {counterReceipt}</p>
          ) : null}
          <OfflineNote sale={sale} />
          <SaleTabs
            sale={sale}
            idPrefix="sale-sheet"
            bodyClassName={css.sheetPanel}
            onChanged={onChanged}
          />
        </>
      ) : null}
    </Modal>
  );
}
