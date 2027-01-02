"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { formatDisplayDate } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import {
  IconAlertTriangle,
  IconCalendar,
  IconEdit,
  IconReceipt,
  IconShield,
  IconShoppingBag,
  IconUser,
  IconX,
} from "@/components/icons";
import { ActionButton, Modal, ModalButton, ModalFooter, StatusBadge } from "@/components/ui";
import { slmcLabel } from "@/lib/slmc";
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
import {
  CancelPrescriptionDialog,
  CorrectPrescriptionDialog,
  LinkCustomerDialog,
  type PrescriptionDialog,
} from "./prescription-dialogs";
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

/**
 * A prescription over the register, in the same sheet a sale and a customer open in. It has no
 * page: `prescriptionHref` links here. Correcting, cancelling and linking happen in it; recording,
 * checking and dispensing happen at a counter.
 */
export function PrescriptionSheet({
  id,
  row,
  branchId,
  canOpenSale,
  canOpenCustomer,
  onChanged,
  onClose,
}: {
  id: string;
  /** The register's row, which names the prescription while the rest loads; null from a link. */
  row: PrescriptionRow | null;
  /** The branch whose register is behind it. A link can open another branch's prescription. */
  branchId: string | null;
  canOpenSale: boolean;
  canOpenCustomer: boolean;
  /** Something about it changed, so the list behind may have too. */
  onChanged: () => void;
  onClose: () => void;
}) {
  const [rx, setRx] = useState<PrescriptionRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("overview");

  const [dialog, setDialog] = useState<PrescriptionDialog | null>(null);
  /** Counts changes made here, so the Activity tab reads itself again. */
  const [changes, setChanges] = useState(0);
  const latestRead = useRef(0);

  const load = useCallback(async () => {
    const read = ++latestRead.current;
    try {
      const next = await fetchPrescription(id);
      if (read !== latestRead.current) return;
      setRx(next);
      setError(null);
    } catch (err) {
      if (read === latestRead.current) setError(err instanceof Error ? err.message : "Couldn't open the prescription");
    }
  }, [id]);

  useEffect(() => {
    void load();
    return () => {
      latestRead.current += 1;
    };
  }, [load]);

  function changed() {
    setDialog(null);
    setChanges((n) => n + 1);
    void load();
    onChanged();
  }

  const shown = rx ?? row;
  const latest = rx?.dispensings[0];
  const dialogProps = rx ? { rx, onClose: () => setDialog(null), onDone: changed } : null;
  return (
    <>
      <Modal
        open
        onClose={onClose}
        // A dialog over it closes first: Esc or a click outside must not take both away.
        canDismiss={dialog === null}
        variant="sheet"
        size="lg"
        title={shown?.rxNumber ?? "Prescription"}
        description={
          shown
            ? [shown.patientName, `issued ${calendarDate(shown.issuedOn)}`, rx?.branch.name].filter(Boolean).join(" · ")
            : undefined
        }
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
                {rx.cancelled ? (
                  <StatusBadge status="cancelled" label="Cancelled" variant="muted" />
                ) : (
                  <>
                    <ValidityState validity={validityOf(rx.validUntil)} />
                    {rx.checkedBy ? null : <StatusBadge status="not_checked" label="Not checked" variant="warning" />}
                  </>
                )}
              </span>
              {rx.canManage && !rx.cancelled ? (
                <span className={css.actions}>
                  <ActionButton
                    variant="secondary"
                    icon={<IconEdit size={14} />}
                    onClick={() => setDialog("correct")}
                    disabled={rx._count.sales > 0}
                    title={
                      rx._count.sales > 0
                        ? "It was already dispensed. Cancel it and record the right one instead."
                        : "Fix the patient, doctor or dates"
                    }
                  >
                    Correct
                  </ActionButton>
                  {canOpenCustomer && !(rx.customer && rx._count.sales > 0) ? (
                    <ActionButton
                      variant="secondary"
                      icon={<IconUser size={14} />}
                      onClick={() => setDialog("customer")}
                    >
                      {rx.customer ? "Change customer" : "Link to customer"}
                    </ActionButton>
                  ) : null}
                  <ActionButton variant="secondary" icon={<IconX size={14} />} onClick={() => setDialog("cancel")}>
                    Cancel prescription
                  </ActionButton>
                </span>
              ) : null}
            </div>
            {branchId && rx.branch.id !== branchId ? (
              <p className={css.elsewhere}>Recorded at {rx.branch.name}, so it isn&apos;t in the list behind.</p>
            ) : null}
            <RecordTabs label="Prescription details" tabs={TABS} active={tab} panelId={PANEL_ID} onChange={setTab} />
            <div
              id={PANEL_ID}
              role="tabpanel"
              aria-labelledby={`${PANEL_ID}-${tab}`}
              className={customersCss.sheetPanel}
            >
              {tab === "overview" ? (
                <Overview rx={rx} canOpenSale={canOpenSale} canOpenCustomer={canOpenCustomer} />
              ) : (
                <PrescriptionActivity
                  key={changes}
                  prescriptionId={rx.id}
                  canOpenSale={canOpenSale}
                  canOpenCustomer={canOpenCustomer}
                />
              )}
            </div>
          </>
        ) : null}
      </Modal>
      {dialogProps && dialog === "correct" ? <CorrectPrescriptionDialog {...dialogProps} /> : null}
      {dialogProps && dialog === "cancel" ? <CancelPrescriptionDialog {...dialogProps} /> : null}
      {dialogProps && dialog === "customer" ? <LinkCustomerDialog {...dialogProps} /> : null}
    </>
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
    .map((sale) => ({ sale, days: daysLate(rx, sale.dispensedAt) }))
    .filter(({ days }) => days > 0);
  const count = rx._count.sales;
  return (
    <>
      {rx.cancelled ? (
        <p className={css.cancelled} role="note">
          <span>
            <b>
              Cancelled on {formatDisplayDate(rx.cancelled.at)}
              {rx.cancelled.by ? ` by ${rx.cancelled.by.fullName}` : ""}.
            </b>{" "}
            {rx.cancelled.reason}
          </span>
        </p>
      ) : null}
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
            sub: rx.cancelled
              ? "Cancelled"
              : [validity.detail, rx.validUntilSource === "rule" ? "pharmacy rule" : null]
                  .filter(Boolean)
                  .join(" · ") || undefined,
            alert: validity.state === "expired" && !rx.cancelled,
            icon: <IconCalendar size={15} />,
          },
          {
            label: "Dispensed",
            value: count === 0 ? "Not yet" : `${count} time${count === 1 ? "" : "s"}`,
            sub: latest
              ? `${count > 1 ? "Last " : ""}${formatDisplayDate(latest.dispensedAt)}`
              : "Nothing sold against it",
            icon: <IconShoppingBag size={15} />,
          },
          {
            label: "Checked",
            value: rx.checkedBy ? rx.checkedBy.fullName : "Not checked",
            sub: rx.checkedBy ? slmcLabel(rx.checkedBy.slmcNumber) : rx.cancelled ? undefined : NOT_CHECKED_HINT,
            icon: <IconShield size={15} />,
          },
        ]}
      />
      <ValidityCard rx={rx} />
      <SoldOnPrescription sales={rx.dispensings} count={count} canOpenSale={canOpenSale} />
      <dl className={`${customersCss.box} ${css.people}`}>
        <div>
          <dt>Patient</dt>
          <dd>{rx.patientName}</dd>
        </div>
        <div>
          <dt>Customer</dt>
          <dd>
            {!rx.customer ? (
              "Not linked"
            ) : canOpenCustomer ? (
              <Link href={`/customers/${rx.customer.id}`} className={customersCss.recordLink}>
                {rx.customer.fullName}
              </Link>
            ) : (
              rx.customer.fullName
            )}
            {rx.customer ? <span>{rx.customer.phone ?? "No phone number"}</span> : <span>Walk-in</span>}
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
          <dd>{rx.recordedBy.fullName}</dd>
        </div>
      </dl>
    </>
  );
}
