"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { formatDayMonth } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { IconFileText, IconReceipt } from "@/components/icons";
import { DataTable, StatusBadge, type Column } from "@/components/ui";
import { apiJson } from "@/lib/auth-client";
import { saleHref } from "@/lib/sale-href";
import type { CustomerPrescription, CustomerPurchasePage, CustomerSale } from "../types";
import { formatDate, formatMoney } from "../utils";
import { RUNS_OUT_SOON_DAYS } from "../customer-row-display";
import css from "../customers.module.css";

const PURCHASES_PAGE_SIZE = 10;
const PRESCRIPTIONS_PAGE_SIZE = 10;

/** Paid, still owed on credit, or what happened to the sale since. */
function SaleStatus({ sale, onCredit }: { sale: CustomerSale; onCredit: boolean }) {
  if (sale.status !== "posted") return <StatusBadge status={sale.status} />;
  if (onCredit) return <StatusBadge status="credit" label="On credit" variant="warning" />;
  return (
    <span className={css.paid}>
      <span className={css.paidDot} aria-hidden />
      Paid
    </span>
  );
}

/** `narrow` puts the branch under the date, for the panel over the list. */
function purchaseColumns(unpaidSaleIds: ReadonlySet<string>, narrow = false): Column<CustomerSale>[] {
  return [
    {
      key: "invoiceNo",
      header: "Receipt",
      render: (sale) => (
        <span className={css.cellStack}>
          <Link href={saleHref(sale.id)} className={css.recordLink}>
            {sale.invoiceNo}
          </Link>
          <span className={css.cellSub}>
            {sale._count.items} {sale._count.items === 1 ? "item" : "items"}
            {sale.prescription ? ` · Rx ${sale.prescription.rxNumber}` : ""}
          </span>
        </span>
      ),
    },
    ...(narrow
      ? [
          {
            key: "soldAt",
            header: "Date and branch",
            width: "11rem",
            render: (sale: CustomerSale) => (
              <span className={css.cellStack}>
                <span>{formatDate(sale.soldAt)}</span>
                <span className={css.cellSub} title={sale.branch.name}>
                  {sale.branch.name}
                </span>
              </span>
            ),
          },
        ]
      : [
          { key: "soldAt", header: "Date", width: "7rem", render: (sale: CustomerSale) => formatDate(sale.soldAt) },
          {
            key: "branch",
            header: "Branch",
            width: "11rem",
            render: (sale: CustomerSale) => <span title={sale.branch.name}>{sale.branch.name}</span>,
          },
        ]),
    {
      key: "grandTotal",
      header: "Total",
      width: "8.25rem",
      align: "right",
      render: (sale) => <span className={css.amount}>{formatMoney(sale.grandTotal)}</span>,
    },
    {
      key: "status",
      header: "Status",
      width: "7.25rem",
      render: (sale) => <SaleStatus sale={sale} onCredit={unpaidSaleIds.has(sale.id)} />,
    },
  ];
}

/**
 * The dispensing record behind a customer: purchases and prescriptions across every branch,
 * because a customer who filled a prescription at one shop and returns to another is ordinary,
 * not an edge case.
 */
export function PurchasesTable({
  sales,
  unpaidSaleIds,
  narrow = false,
}: {
  sales: CustomerSale[];
  /** Sales with credit still owed, which aren't "Paid". */
  unpaidSaleIds: ReadonlySet<string>;
  narrow?: boolean;
}) {
  return (
    <div className={css.flushTable}>
      <DataTable
        variant="list"
        minTableWidth={narrow ? "620px" : "700px"}
        columns={purchaseColumns(unpaidSaleIds, narrow)}
        data={sales}
        rowKey={(sale) => sale.id}
        pageSize={Math.max(sales.length, 1)}
        fixedLayout
        emptyIcon={<IconReceipt size={24} />}
        emptyTitle="No purchases yet"
        emptyDescription="What they buy at any branch shows here."
      />
    </div>
  );
}

/** Everything they bought, a page at a time from the server. */
export function PurchasesTab({
  customerId,
  unpaidSaleIds,
  narrow = false,
}: {
  customerId: string;
  unpaidSaleIds: ReadonlySet<string>;
  narrow?: boolean;
}) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<CustomerPurchasePage | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setError(null);
    apiJson<CustomerPurchasePage>(
      `/customers/${customerId}/purchases?page=${page}&pageSize=${PURCHASES_PAGE_SIZE}`,
    )
      .then((res) => live && setData(res))
      .catch((err: unknown) => {
        if (live) setError(err instanceof Error ? err.message : "Couldn't load the purchases");
      });
    return () => {
      live = false;
    };
  }, [customerId, page]);

  return (
    <div className={css.flushTable}>
      {error ? <Alert variant="error">{error}</Alert> : null}
      {error && !data ? null : (
        <DataTable
          variant="list"
          minTableWidth={narrow ? "620px" : "700px"}
          columns={purchaseColumns(unpaidSaleIds, narrow)}
          data={data?.items ?? []}
          rowKey={(sale) => sale.id}
          loading={data === null}
          page={page}
          pageSize={PURCHASES_PAGE_SIZE}
          total={data?.total ?? 0}
          onPageChange={setPage}
          fixedLayout
          emptyIcon={<IconReceipt size={24} />}
          emptyTitle="No purchases yet"
          emptyDescription="What they buy at any branch shows here."
        />
      )}
    </div>
  );
}

/** Still good to dispense from today: no end date, or one that hasn't passed. */
export function isActivePrescription(rx: { validUntil: string | null }, today: Date = new Date()): boolean {
  return daysLeft(rx, today) >= 0;
}

/** Whole days until a prescription ends, counted in the person's own calendar; endless without one. */
function daysLeft(rx: { validUntil: string | null }, today: Date): number {
  if (!rx.validUntil) return Infinity;
  const start = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.floor((new Date(rx.validUntil).getTime() - start) / 86_400_000);
}

/** Validity is what a pharmacist checks first on a repeat: expired, running out soon, or good until. */
export function prescriptionValidity(
  rx: { validUntil: string | null },
  today: Date = new Date(),
): { label: string; tone: "plain" | "soon" | "expired" } {
  if (!rx.validUntil) return { label: "No end date", tone: "plain" };
  const days = daysLeft(rx, today);
  if (days < 0) return { label: "Expired", tone: "expired" };
  // The end date is a calendar day stored at midnight UTC.
  if (days <= RUNS_OUT_SOON_DAYS) {
    return { label: `Runs out ${formatDayMonth(rx.validUntil, { timeZone: "UTC" })}`, tone: "soon" };
  }
  return { label: `Valid to ${formatDate(rx.validUntil)}`, tone: "plain" };
}

const PRESCRIPTION_COLUMNS: Column<CustomerPrescription>[] = [
  {
    key: "rxNumber",
    header: "Prescription",
    render: (rx) => (
      <span className={css.cellStack}>
        <span className={css.cellMain}>{rx.rxNumber}</span>
        <span className={css.cellSub}>
          {formatDate(rx.issuedOn)} · {rx.branch.name}
        </span>
      </span>
    ),
  },
  {
    key: "patient",
    header: "Patient and doctor",
    width: "11rem",
    render: (rx) => (
      <span className={css.cellStack}>
        <span>{rx.patientName}</span>
        <span className={css.cellSub}>Dr {rx.doctorName}</span>
      </span>
    ),
  },
  {
    key: "recordedBy",
    header: "Recorded by",
    width: "15rem",
    render: (rx) => {
      const checked = rx.checkedBy
        ? `Checked by ${rx.checkedBy.fullName} (SLMC ${rx.checkedBy.slmcNumber})`
        : "Not checked by a pharmacist";
      return (
        <span className={css.cellStack}>
          <span>{rx.recordedBy.fullName}</span>
          <span
            className={css.cellSub}
            title={
              rx.checkedBy
                ? checked
                : "Recorded on the web before registrations were checked there"
            }
          >
            {checked}
          </span>
        </span>
      );
    },
  },
  {
    key: "validity",
    header: "Validity",
    width: "10rem",
    render: (rx) => {
      const { label, tone } = prescriptionValidity(rx);
      if (tone === "plain") return label;
      return tone === "soon" ? (
        <StatusBadge status="runs_out" label={label} variant="warning" />
      ) : (
        <StatusBadge status="expired" label={label} variant="muted" />
      );
    },
  },
];

export function PrescriptionsTable({
  prescriptions,
  total,
}: {
  prescriptions: CustomerPrescription[];
  /** How many they have in all, to say so when only the latest are listed. */
  total?: number;
}) {
  return (
    <div className={css.flushTable}>
      {total !== undefined && total > prescriptions.length ? (
        <p className={css.tableNote}>
          The latest {prescriptions.length} of {total} are listed.
        </p>
      ) : null}
      <DataTable
        variant="list"
        minTableWidth="720px"
        columns={PRESCRIPTION_COLUMNS}
        data={prescriptions}
        rowKey={(rx) => rx.id}
        pageSize={PRESCRIPTIONS_PAGE_SIZE}
        fixedLayout
        emptyIcon={<IconFileText size={24} />}
        emptyTitle="No prescriptions yet"
        emptyDescription="Prescriptions recorded for them at any branch show here."
      />
    </div>
  );
}
