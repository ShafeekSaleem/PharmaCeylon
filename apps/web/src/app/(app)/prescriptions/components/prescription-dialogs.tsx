"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { Alert } from "@/components/alert";
import { IconSearch } from "@/components/icons";
import { FormField, Modal, ModalButton, ModalFooter } from "@/components/ui";
import { pharmacyDay } from "@/lib/pharmacy-day";
import customersCss from "../../customers/customers.module.css";
import {
  cancelPrescription,
  correctPrescription,
  linkPrescriptionCustomer,
  searchCustomers,
  type CustomerMatch,
} from "../prescriptions-api";
import { calendarDate, monthCount } from "../rx-row-display";
import type { PrescriptionRecord } from "../types";
import css from "../prescriptions.module.css";

export type PrescriptionDialog = "correct" | "cancel" | "customer";

const SEARCH_DELAY_MS = 250;
const REASON_MAX = 300;

type DialogProps = { rx: PrescriptionRecord; onClose: () => void; onDone: () => void };

/** Runs the save, keeps the dialog open while it does, and shows why it failed. */
function useSave(onDone: () => void) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save(work: () => Promise<unknown>) {
    setSaving(true);
    setError(null);
    try {
      await work();
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the change");
      setSaving(false);
    }
  }
  return { saving, error, setError, save };
}

function Actions({
  label,
  danger = false,
  disabled = false,
  saving,
  onClose,
  onSave,
  back = "Close",
}: {
  label: string;
  danger?: boolean;
  disabled?: boolean;
  saving: boolean;
  onClose: () => void;
  onSave: () => void;
  back?: string;
}): ReactNode {
  return (
    <ModalFooter>
      <ModalButton onClick={onClose} disabled={saving}>
        {back}
      </ModalButton>
      <ModalButton variant={danger ? "danger" : "primary"} onClick={onSave} loading={saving} disabled={disabled}>
        {label}
      </ModalButton>
    </ModalFooter>
  );
}

/** Fixes what was typed wrong, until something is sold on it. */
export function CorrectPrescriptionDialog({ rx, onClose, onDone }: DialogProps) {
  const [values, setValues] = useState({
    patientName: rx.patientName,
    doctorName: rx.doctorName,
    doctorRegNo: rx.doctorRegNo ?? "",
    issuedOn: rx.issuedOn.slice(0, 10),
    // A date the rule set isn't the doctor's, so the field stays empty. Sent empty, the server keeps
    // it unless the issue date changes.
    validUntil: rx.validUntil && rx.validUntilSource !== "rule" ? rx.validUntil.slice(0, 10) : "",
  });
  const { saving, error, setError, save } = useSave(onDone);
  const field = (name: keyof typeof values) => ({
    value: values[name],
    onChange: (event: { target: { value: string } }) => setValues((v) => ({ ...v, [name]: event.target.value })),
    disabled: saving,
  });
  const months = monthCount(rx.validityMonths);
  const keepsRuledEnd = rx.validUntilSource === "rule" && values.issuedOn === rx.issuedOn.slice(0, 10);
  const endHint =
    keepsRuledEnd && rx.validUntil
      ? `Ends ${calendarDate(rx.validUntil)} by pharmacy rule. Fill it in only if the doctor wrote a date.`
      : months
        ? `Leave empty if the doctor wrote none: it lasts ${months} from its issue date.`
        : "Leave empty if the doctor wrote none.";

  function submit() {
    if (values.patientName.trim().length < 2 || values.doctorName.trim().length < 2)
      return setError("Enter the patient's and the doctor's names.");
    if (!values.issuedOn) return setError("Enter the date it was issued.");
    if (values.validUntil && values.validUntil < values.issuedOn)
      return setError("The end date can't be before the issue date.");
    void save(() =>
      correctPrescription(rx.id, {
        revision: rx.revision ?? 1,
        patientName: values.patientName.trim(),
        doctorName: values.doctorName.trim(),
        doctorRegNo: values.doctorRegNo.trim() || null,
        issuedOn: values.issuedOn,
        validUntil: values.validUntil || null,
      }),
    );
  }

  return (
    <Modal
      open
      elevated
      onClose={onClose}
      canDismiss={!saving}
      title={`Correct ${rx.rxNumber}`}
      description="The old and new details are both kept in its activity."
      footer={<Actions label="Save correction" saving={saving} onClose={onClose} onSave={submit} />}
    >
      {error ? <Alert variant="error">{error}</Alert> : null}
      <div className={customersCss.formGrid}>
        <FormField label="Patient" required {...field("patientName")} />
        <FormField label="Doctor" required hint="Without the Dr" {...field("doctorName")} />
        <FormField label="Doctor's registration no. (optional)" {...field("doctorRegNo")} />
        <FormField
          label="Issued on"
          type="date"
          required
          max={new Date(pharmacyDay()).toISOString().slice(0, 10)}
          {...field("issuedOn")}
        />
        <FormField
          label="Valid until (optional)"
          type="date"
          min={values.issuedOn || undefined}
          hint={endHint}
          {...field("validUntil")}
        />
      </div>
      {rx.checkedBy ? (
        <Alert variant="warning">
          {rx.checkedBy.fullName}&apos;s check is cleared. A pharmacist needs to check it again at a counter.
          {rx.hasCounter === false
            ? ` ${rx.branch.name} isn't live on PharmaCeylon POS yet, so it stays Not checked until it is.`
            : null}
        </Alert>
      ) : null}
    </Modal>
  );
}

/** Stops it being dispensed from now on, and says why. */
export function CancelPrescriptionDialog({ rx, onClose, onDone }: DialogProps) {
  const [reason, setReason] = useState("");
  const { saving, error, save } = useSave(onDone);
  const sold = rx._count.sales;
  return (
    <Modal
      open
      elevated
      size="sm"
      onClose={onClose}
      canDismiss={!saving}
      title={`Cancel ${rx.rxNumber}?`}
      description={`Counters can't dispense on it any more, and this can't be undone. It stays on record under Cancelled${
        sold > 0 ? `, with the ${sold === 1 ? "sale" : `${sold} sales`} already made on it` : ""
      }.`}
      footer={
        <Actions
          label="Cancel prescription"
          back="Keep it"
          danger
          saving={saving}
          disabled={reason.trim().length < 3}
          onClose={onClose}
          onSave={() => void save(() => cancelPrescription(rx.id, reason.trim()))}
        />
      }
    >
      {error ? <Alert variant="error">{error}</Alert> : null}
      <FormField
        as="textarea"
        label="Why is it cancelled?"
        required
        rows={2}
        maxLength={REASON_MAX}
        placeholder="e.g. Recorded twice, or the doctor replaced it"
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        disabled={saving}
      />
    </Modal>
  );
}

/** Puts it on a customer's record. Nothing the pharmacist checked changes. */
export function LinkCustomerDialog({ rx, onClose, onDone }: DialogProps) {
  // The patient is usually the customer, so the search starts with their name.
  const [q, setQ] = useState(rx.customer ? "" : rx.patientName);
  const [matches, setMatches] = useState<CustomerMatch[] | null>(null);
  const [picked, setPicked] = useState<CustomerMatch | null>(null);
  const { saving, error, setError, save } = useSave(onDone);
  const searchId = useId();
  const term = q.trim();

  useEffect(() => {
    setPicked(null);
    if (term.length < 2) {
      setMatches(null);
      return;
    }
    let live = true;
    const timer = window.setTimeout(() => {
      searchCustomers(term).then(
        (found) => live && setMatches(found.filter((c) => c.id !== rx.customer?.id)),
        (err: unknown) => live && setError(err instanceof Error ? err.message : "Couldn't search the customers"),
      );
    }, SEARCH_DELAY_MS);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [term, rx.customer?.id, setError]);

  return (
    <Modal
      open
      elevated
      size="sm"
      onClose={onClose}
      canDismiss={!saving}
      title={rx.customer ? "Change the customer" : "Link to a customer"}
      description={`${rx.rxNumber} for ${rx.patientName} will show on their page.`}
      footer={
        <Actions
          label={picked ? `Link to ${picked.fullName}` : "Link"}
          saving={saving}
          disabled={!picked}
          onClose={onClose}
          onSave={() => void save(() => linkPrescriptionCustomer(rx.id, picked!.id))}
        />
      }
    >
      {error ? <Alert variant="error">{error}</Alert> : null}
      {rx.customer ? (
        <p className={css.currentCustomer}>
          <span>
            Now on <b>{rx.customer.fullName}</b>&apos;s record
          </span>
          <button
            type="button"
            className={customersCss.textButton}
            disabled={saving}
            onClick={() => void save(() => linkPrescriptionCustomer(rx.id, null))}
          >
            Take it off
          </button>
        </p>
      ) : null}
      <div className={css.customerSearch}>
        <IconSearch size={15} aria-hidden />
        <input
          id={searchId}
          type="search"
          aria-label="Find a customer"
          placeholder="Name or phone"
          value={q}
          onChange={(event) => setQ(event.target.value)}
          disabled={saving}
        />
      </div>
      {matches === null ? (
        <p className={customersCss.muted}>{term.length < 2 ? "Type at least two letters." : "Searching…"}</p>
      ) : matches.length === 0 ? (
        <p className={customersCss.muted}>No customer matches. Add them on Customers first.</p>
      ) : (
        <ul className={css.customerList} aria-label="Customers">
          {matches.map((customer) => (
            <li key={customer.id}>
              <button
                type="button"
                aria-pressed={picked?.id === customer.id}
                disabled={saving}
                onClick={() => setPicked(customer)}
              >
                <span>{customer.fullName}</span>
                <span>{customer.phone ?? "No phone number"}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
