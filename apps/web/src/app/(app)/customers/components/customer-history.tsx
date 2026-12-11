import Link from "next/link";
import { StatusBadge } from "@/components/ui";
import { IconFileText, IconReceipt } from "@/components/icons";
import type { CustomerProfile } from "../types";
import { formatDate, formatMoney } from "../utils";
import css from "../customers.module.css";

/**
 * The dispensing record behind a customer: purchases and prescriptions across every branch,
 * because a customer who filled a prescription at one shop and returns to another is ordinary,
 * not an edge case. Moved here from the old detail modal when the record became a page (C1 #397).
 */
export function PurchasesList({ sales }: { sales: CustomerProfile["sales"] }) {
  if (sales.length === 0) {
    return (
      <p className={css.empty}>
        <IconReceipt size={18} /> No purchases recorded yet.
      </p>
    );
  }
  return (
    <div className={`${css.historyList} ${css.historyFull}`}>
      {sales.map((sale) => (
        <div key={sale.id} className={css.historyRow}>
          <div className={css.historyMain}>
            <Link href={`/sales/${sale.id}`} className={css.historyTitle}>
              {sale.invoiceNo}
            </Link>
            <span className={css.historyMeta}>
              {formatDate(sale.soldAt)} · {sale.branch.name} · {sale._count.items}{" "}
              {sale._count.items === 1 ? "item" : "items"}
              {sale.prescription ? ` · Rx ${sale.prescription.rxNumber}` : ""}
            </span>
          </div>
          <div className={css.historyRight}>
            <span className={css.historyAmount}>{formatMoney(sale.grandTotal)}</span>
            {sale.status !== "posted" ? <StatusBadge status={sale.status} /> : null}
          </div>
        </div>
      ))}
    </div>
  );
}

export function PrescriptionsList({ prescriptions }: { prescriptions: CustomerProfile["prescriptions"] }) {
  if (prescriptions.length === 0) {
    return (
      <p className={css.empty}>
        <IconFileText size={18} /> No prescriptions recorded yet.
      </p>
    );
  }
  return (
    <div className={`${css.historyList} ${css.historyFull}`}>
      {prescriptions.map((rx) => {
        const expired = rx.validUntil !== null && new Date(rx.validUntil) < new Date();
        return (
          <div key={rx.id} className={css.historyRow}>
            <div className={css.historyMain}>
              <span className={css.historyTitle}>{rx.rxNumber}</span>
              <span className={css.historyMeta}>
                {rx.patientName} · Dr {rx.doctorName} · {formatDate(rx.issuedOn)} · {rx.branch.name}
              </span>
              <span className={css.historyMeta}>
                Recorded by {rx.recordedBy.fullName} · Pharmacist checked by{" "}
                {rx.checkedBy
                  ? `${rx.checkedBy.fullName} (SLMC ${rx.checkedBy.slmcNumber})`
                  : "nobody: recorded on the web before registrations were checked there"}
              </span>
            </div>
            <div className={css.historyRight}>
              {/* Validity is the thing a pharmacist checks first on a repeat, so it earns the
                  badge rather than a date. */}
              {rx.validUntil ? (
                <StatusBadge
                  status={expired ? "expired" : "active"}
                  label={expired ? "Expired" : `Valid to ${formatDate(rx.validUntil)}`}
                />
              ) : (
                <span className={css.historyMeta}>No expiry</span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function ContactDetails({ customer }: { customer: CustomerProfile["customer"] }) {
  return (
    <dl className={css.detailList}>
      <div>
        <dt>Mobile</dt>
        <dd>{customer.phone ?? "—"}</dd>
      </div>
      <div>
        <dt>Email</dt>
        <dd>{customer.email ?? "—"}</dd>
      </div>
      <div>
        <dt>Address</dt>
        <dd>{customer.address ?? "—"}</dd>
      </div>
      <div>
        <dt>Notes</dt>
        <dd>{customer.notes ?? "—"}</dd>
      </div>
      <div>
        <dt>Registered</dt>
        <dd>{formatDate(customer.createdAt)}</dd>
      </div>
    </dl>
  );
}
