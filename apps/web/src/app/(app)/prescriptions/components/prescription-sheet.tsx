"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { formatDisplayDate } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { IconAlertTriangle, IconCalendar, IconReceipt, IconShield, IconShoppingBag } from "@/components/icons";
import { Modal, ModalButton, ModalFooter, StatusBadge } from "@/components/ui";
import { saleHref } from "@/lib/sale-href";
import { CustomerNotes } from "../../customers/components/customer-notes";
import { MetricStrip } from "../../customers/components/metric-strip";
import { RecordTabs, type RecordTab } from "../../customers/components/record-tabs";
import customersCss from "../../customers/customers.module.css";
import { NOT_CHECKED_HINT } from "../prescription-people";
import { fetchPrescription } from "../prescriptions-api";
import { calendarDate, dayCount, daysLate, validityOf, type Validity } from "../rx-row-display";
import type { PrescriptionRecord, PrescriptionRow } from "../types";
import { PrescriptionActivity } from "./prescription-activity";
import { SoldOnPrescription } from "./sold-items";
import { ValidityCard } from "./validity-card";
import css from "../prescriptions.module.css";

type Tab = "overview" | "activity";

const TABS: RecordTab<Tab>[] = [
  { id: "overview", label: "Overview" },
  { id: "activity", label: "Activity" },
];
const PANEL_ID = "prescription-sheet";

function ValidityState({ validity }: { validity: Validity }) {
  const { state, detail } = validity;
  const label = state === "expired" ? "Expired" : state === "soon" ? detail : "Valid";
  return <span className={`${css.state} ${css[`state_${state}`] ?? ""}`}>{label}</span>;
}

/** A prescription over the register, in the same sheet a sale and a customer open in. It has no page. */
export function PrescriptionSheet({
  row,
  canOpenSale,
  canOpenCustomer,
  onClose,
}: {
  /** The register's row, which names the prescription while the rest loads. */
  row: PrescriptionRow;
  canOpenSale: boolean;
  canOpenCustomer: boolean;
  onClose: () => void;
}) {
  const [rx, setRx] = useState<PrescriptionRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("overview");

  useEffect(() => {
    let live = true;
    fetchPrescription(row.id)
      .then((next) => live && setRx(next))
      .catch((err: unknown) => live && setError(err instanceof Error ? err.message : "Couldn't open the prescription"));
    return () => {
      live = false;
    };
  }, [row.id]);

  const shown = rx ?? row;
  const latest = rx?.dispensings[0];
  return (
    <Modal
      open
      onClose={onClose}
      variant="sheet"
      size="lg"
      title={row.rxNumber}
      description={[shown.patientName, `issued ${calendarDate(shown.issuedOn)}`, rx?.branch.name]
        .filter(Boolean)
        .join(" · ")}
      footer={
        <ModalFooter>
          {canOpenSale && latest ? (
            <Link href={saleHref(latest.saleId)} className={`${customersCss.sheetLink} ${css.saleLink}`}>
              <IconReceipt size={15} aria-hidden />
              {rx.dispensings.length > 1 ? "Open last sale" : "Open sale"}
            </Link>
          ) : null}
          <ModalButton variant="primary" onClick={onClose}>
            Done
          </ModalButton>
        </ModalFooter>
      }
    >
      {error ? <Alert variant="error">{error}</Alert> : null}
      {!rx && !error ? (
        <p className={customersCss.muted} role="status">
          Loading prescription…
        </p>
      ) : null}
      {rx ? (
        <>
          <div className={customersCss.sheetHead}>
            <span className={customersCss.sheetState}>
              <ValidityState validity={validityOf(rx.validUntil)} />
              {rx.checkedBy ? null : <StatusBadge status="not_checked" label="Not checked" variant="warning" />}
            </span>
          </div>
          <RecordTabs label="Prescription details" tabs={TABS} active={tab} panelId={PANEL_ID} onChange={setTab} />
          <div id={PANEL_ID} role="tabpanel" aria-labelledby={`${PANEL_ID}-${tab}`} className={customersCss.sheetPanel}>
            {tab === "overview" ? (
              <Overview rx={rx} canOpenSale={canOpenSale} canOpenCustomer={canOpenCustomer} />
            ) : (
              <PrescriptionActivity prescriptionId={rx.id} canOpenSale={canOpenSale} />
            )}
          </div>
        </>
      ) : null}
    </Modal>
  );
}

function Overview({
  rx,
  canOpenSale,
  canOpenCustomer,
}: {
  rx: PrescriptionRecord;
  canOpenSale: boolean;
  canOpenCustomer: boolean;
}) {
  const validity = validityOf(rx.validUntil);
  const latest = rx.dispensings[0];
  const late = rx.dispensings
    .map((sale) => ({ sale, days: daysLate(rx.validUntil, sale.dispensedAt) }))
    .filter(({ days }) => days > 0);
  const count = rx._count.sales;
  return (
    <>
      {late.length > 0 && rx.validUntil ? (
        <p className={css.late} role="note">
          <IconAlertTriangle size={16} aria-hidden />
          <span>
            <b>Dispensed after it ended.</b> It ended on {calendarDate(rx.validUntil)}.{" "}
            {late.length === 1
              ? `${late[0]!.sale.invoiceNo} was sold on ${formatDisplayDate(late[0]!.sale.dispensedAt)}, ${dayCount(late[0]!.days)} later.`
              : `${late.length} sales were made against it after that.`}
          </span>
        </p>
      ) : null}
      {rx.notes ? <CustomerNotes notes={rx.notes} /> : null}
      <MetricStrip
        metrics={[
          {
            label: "Valid until",
            value: validity.date ?? "No end date",
            sub: validity.detail ?? undefined,
            alert: validity.state === "expired",
            icon: <IconCalendar size={15} />,
          },
          {
            label: "Dispensed",
            value: count === 0 ? "Not yet" : `${count} time${count === 1 ? "" : "s"}`,
            sub: latest ? `${count > 1 ? "Last " : ""}${formatDisplayDate(latest.dispensedAt)}` : "Nothing sold against it",
            icon: <IconShoppingBag size={15} />,
          },
          {
            label: "Checked",
            value: rx.checkedBy ? rx.checkedBy.fullName : "Not checked",
            sub: rx.checkedBy ? `SLMC ${rx.checkedBy.slmcNumber}` : NOT_CHECKED_HINT,
            icon: <IconShield size={15} />,
          },
        ]}
      />
      <ValidityCard rx={rx} />
      <SoldOnPrescription sales={rx.dispensings} count={count} canOpenSale={canOpenSale} />
      <dl className={`${customersCss.box} ${css.people}`}>
        <div>
          <dt>Patient</dt>
          <dd>
            {rx.customer && canOpenCustomer ? (
              <Link href={`/customers/${rx.customer.id}`} className={customersCss.recordLink}>
                {rx.patientName}
              </Link>
            ) : (
              rx.patientName
            )}
            <span>
              {!rx.customer
                ? "Not linked to a customer"
                : rx.customer.fullName === rx.patientName
                  ? (rx.customer.phone ?? "No phone number")
                  : `On ${rx.customer.fullName}'s record`}
            </span>
          </dd>
        </div>
        <div>
          <dt>Doctor</dt>
          <dd>
            Dr {rx.doctorName}
            <span>{rx.doctorRegNo ? `Reg ${rx.doctorRegNo}` : "No registration number"}</span>
          </dd>
        </div>
        <div>
          <dt>Recorded by</dt>
          <dd>
            {rx.recordedBy.fullName}
            {rx.checkedBy ? null : <span>On the web</span>}
          </dd>
        </div>
      </dl>
    </>
  );
}
