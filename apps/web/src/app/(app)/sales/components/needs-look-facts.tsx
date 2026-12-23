"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import {
  clearsOnUploadBadge,
  incidentNoteStatusBadge,
  unresolvedMoneyStatusBadge,
} from "../sync-badges";
import { paymentMethodLabel, supportHeldReasonLabel } from "../support-labels";
import type {
  CollectedMoneyRow,
  PaymentRecoveryRow,
  SaleIncidentNoteRow,
} from "../types";
import { DASH, formatDateTime, minorToMoney } from "../utils";
import css from "../sales.module.css";

/**
 * What the counter sent about a Needs a look record, read-only. These moved here from the old
 * Payments to recover, Money not matched and Incident notes pages when SH1 folded those pages
 * into the Needs a look tab.
 */
function Fact({
  label,
  wide,
  children,
}: {
  label: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={wide ? `${css.fact} ${css.factSpan}` : css.fact}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function SaleLink({
  sale,
}: {
  sale: { id: string; invoiceNo: string } | null | undefined;
}) {
  return sale ? (
    <Link href={`/sales/${sale.id}`}>{sale.invoiceNo}</Link>
  ) : (
    <>{DASH}</>
  );
}

export function PaymentRecoveryFacts({ row }: { row: PaymentRecoveryRow }) {
  return (
    <dl className={css.facts}>
      <Fact label="Counter">{row.terminalLabel}</Fact>
      <Fact label="Amount">
        <span className={css.amount}>{minorToMoney(row.amountMinor)}</span>
      </Fact>
      <Fact label="Held because" wide>
        {supportHeldReasonLabel(row.heldReason)}
      </Fact>
      <Fact label="What happened" wide>
        {row.explanation}
      </Fact>
      <Fact label="Provider ref">{row.providerReference || DASH}</Fact>
      <Fact label="Approval code">{row.approvalCode || DASH}</Fact>
      <Fact label="Card state" wide>
        {row.cardState || DASH}
      </Fact>
      <Fact label="Recorded">{formatDateTime(row.recordedAt)}</Fact>
      <Fact label="Reached the server">{formatDateTime(row.receivedAt)}</Fact>
      <Fact label="Linked sale">
        <SaleLink sale={row.sale} />
      </Fact>
      <Fact label="Clears on upload">
        {row.clearsOnUpload ? (
          clearsOnUploadBadge(true)
        ) : (
          <span className={css.muted}>No</span>
        )}
      </Fact>
    </dl>
  );
}

export function CollectedMoneyFacts({ row }: { row: CollectedMoneyRow }) {
  return (
    <dl className={css.facts}>
      <Fact label="Amount">
        <span className={css.amount}>{minorToMoney(row.amountMinor)}</span>
      </Fact>
      <Fact label="Method">{paymentMethodLabel(row.method)}</Fact>
      <Fact label="Status">{unresolvedMoneyStatusBadge()}</Fact>
      <Fact label="Provider ref">{row.providerReference || DASH}</Fact>
      <Fact label="Approval code">{row.approvalCode || DASH}</Fact>
      <Fact label="Approved">
        {row.approvedAt ? formatDateTime(row.approvedAt) : DASH}
      </Fact>
      <Fact label="Collected">{formatDateTime(row.collectedAt)}</Fact>
      <Fact label="Shift">{row.shiftNumber ?? DASH}</Fact>
      <Fact label="Staff">{row.staffName}</Fact>
      <Fact label="Receipt number">{row.receiptNumber ?? DASH}</Fact>
    </dl>
  );
}

export function IncidentNoteFacts({ row }: { row: SaleIncidentNoteRow }) {
  return (
    <dl className={css.facts}>
      <Fact label="Counter">{row.terminalLabel}</Fact>
      <Fact label="Till">{row.registerLabel ?? DASH}</Fact>
      <Fact label="Status">{incidentNoteStatusBadge(row.status)}</Fact>
      <Fact label="Category">{row.incidentCategory || DASH}</Fact>
      {row.status === "held" && row.heldReason ? (
        <Fact label="Held because" wide>
          {supportHeldReasonLabel(row.heldReason)}
        </Fact>
      ) : null}
      <Fact label="What they wrote" wide>
        {row.description || DASH}
      </Fact>
      <Fact label="Recorded">{formatDateTime(row.recordedAt)}</Fact>
      <Fact label="Reached the server">{formatDateTime(row.receivedAt)}</Fact>
      <Fact label="Recorded by">{row.recordedBy?.fullName ?? DASH}</Fact>
      <Fact label="Linked sale">
        <SaleLink sale={row.sale} />
      </Fact>
    </dl>
  );
}
