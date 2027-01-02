"use client";

import { useEffect, useState } from "react";
import { slmcLabel } from "@/lib/slmc";
import { Alert } from "@/components/alert";
import { FormField, Modal, ModalButton, ModalFooter } from "@/components/ui";
import { revokeRegistration } from "../api";
import type { PharmacistRegistration } from "../registration-model";
import css from "../registrations.module.css";

type Props = {
  registration: PharmacistRegistration | null;
  onClose: () => void;
  onRevoked: (row: PharmacistRegistration) => void;
};

/** Revoke a registration, with the reason kept beside it (owner only, #301). */
export function RevokeRegistrationModal({ registration, onClose, onRevoked }: Props) {
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setReason("");
    setError(null);
  }, [registration]);

  async function revoke() {
    if (!registration || !reason.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      onRevoked(await revokeRegistration(registration.id, reason.trim()));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't revoke the registration.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={registration !== null}
      onClose={onClose}
      title={registration ? `Revoke ${registration.fullName}'s registration` : "Revoke registration"}
      description="They can no longer dispense controlled medicines or check prescriptions until a new registration is recorded. The record is kept."
      size="sm"
      footer={
        <ModalFooter>
          <ModalButton onClick={onClose} disabled={saving}>
            Cancel
          </ModalButton>
          <ModalButton variant="danger" onClick={() => void revoke()} disabled={!reason.trim() || saving} loading={saving}>
            Revoke
          </ModalButton>
        </ModalFooter>
      }
    >
      <div className={css.form}>
        {registration ? (
          <p className={css.hint}>
            {slmcLabel(registration.slmcNumber)}, expires {registration.expiresOn}.
          </p>
        ) : null}
        <FormField
          as="textarea"
          label="Reason"
          required
          rows={3}
          maxLength={500}
          value={reason}
          placeholder="e.g. Left the pharmacy, registration suspended"
          onChange={(e) => setReason(e.target.value)}
        />
        {error ? <Alert variant="error">{error}</Alert> : null}
      </div>
    </Modal>
  );
}
