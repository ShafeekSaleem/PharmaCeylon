"use client";

import { useEffect, useState } from "react";
import { Alert } from "@/components/alert";
import { DatePicker, FormField, Modal, ModalButton, ModalFooter } from "@/components/ui";
import { recordRegistration } from "../api";
import {
  addDays,
  dayKey,
  isSlmcNumber,
  normaliseSlmcNumber,
  type PharmacistRegistration,
} from "../registration-model";
import css from "../registrations.module.css";

type StaffOption = { id: string; fullName: string; email: string };

type Props = {
  open: boolean;
  /** Active staff who can be given a registration. */
  staff: readonly StaffOption[];
  /** Renewing: the registration being replaced. Its staff member is fixed. */
  renewing?: PharmacistRegistration | null;
  onClose: () => void;
  onSaved: (row: PharmacistRegistration) => void;
};

/**
 * Record or renew a pharmacist's SLMC registration (owner only, #301). Renewing records a new
 * registration and the API revokes the one it replaces in the same transaction.
 */
export function RecordRegistrationModal({ open, staff, renewing, onClose, onSaved }: Props) {
  const today = dayKey(new Date());
  const [userId, setUserId] = useState("");
  const [number, setNumber] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setUserId(renewing?.userId ?? "");
    setNumber(renewing?.slmcNumber ?? "");
    setExpiresOn("");
    setError(null);
  }, [open, renewing]);

  const slmcNumber = normaliseSlmcNumber(number);
  const numberProblem =
    number.trim() && !isSlmcNumber(slmcNumber)
      ? "Letters, digits, / or -, up to 32 characters."
      : undefined;
  const ready = Boolean(userId && slmcNumber && !numberProblem && expiresOn) && !saving;

  async function save() {
    if (!ready) return;
    setSaving(true);
    setError(null);
    try {
      onSaved(await recordRegistration({ userId, slmcNumber, expiresOn }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't record the registration.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={renewing ? `Renew ${renewing.fullName}'s registration` : "Record an SLMC registration"}
      description="Controlled medicines and prescriptions are checked against current registrations. Only an owner can record one."
      size="md"
      footer={
        <ModalFooter>
          <ModalButton onClick={onClose} disabled={saving}>
            Cancel
          </ModalButton>
          <ModalButton variant="primary" onClick={() => void save()} disabled={!ready} loading={saving}>
            {renewing ? "Renew registration" : "Record registration"}
          </ModalButton>
        </ModalFooter>
      }
    >
      <div className={css.form}>
        <FormField
          as="select"
          label="Staff member"
          required
          value={userId}
          disabled={Boolean(renewing)}
          onChange={(e) => setUserId(e.target.value)}
        >
          <option value="">Choose a staff member</option>
          {renewing && !staff.some((s) => s.id === renewing.userId) ? (
            <option value={renewing.userId}>{renewing.fullName}</option>
          ) : null}
          {staff.map((s) => (
            <option key={s.id} value={s.id}>
              {s.fullName} · {s.email}
            </option>
          ))}
        </FormField>
        <FormField
          label="SLMC registration number"
          required
          value={number}
          maxLength={32}
          autoComplete="off"
          placeholder="e.g. PH/12345"
          error={numberProblem}
          hint={slmcNumber && !numberProblem ? `Stored as ${slmcNumber}` : undefined}
          onChange={(e) => setNumber(e.target.value)}
        />
        <div className={css.dateField}>
          <span className={css.fieldLabel}>Expires on</span>
          <DatePicker
            variant="field"
            label="Expires on"
            value={expiresOn}
            min={today}
            max={addDays(today, 3652)}
            placeholder="Select a date"
            onChange={setExpiresOn}
          />
          <small className={css.hint}>
            Current through this day. It can be today, but not past, and at most 10 years away.
          </small>
        </div>
        {renewing ? (
          <p className={css.hint}>
            This replaces registration {renewing.slmcNumber} (expires {renewing.expiresOn}). The old
            one is kept as revoked.
          </p>
        ) : null}
        {error ? <Alert variant="error">{error}</Alert> : null}
      </div>
    </Modal>
  );
}
