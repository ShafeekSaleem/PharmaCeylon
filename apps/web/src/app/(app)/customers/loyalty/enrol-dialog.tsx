"use client";

import { useEffect, useState } from "react";
import type { LoyaltyMemberSummary } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { Modal, ModalButton, ModalFooter } from "@/components/ui";
import { loyaltyApi } from "./loyalty-api";
import css from "./loyalty.module.css";

/**
 * C1 #397: sign a customer up from their page. The customer has to agree to the wording shown,
 * exactly; it is saved with the time, the branch and who took it. The starting tier comes from
 * the last 12 months of sales, which earn no points.
 */
export function EnrolDialog({
  open,
  customerId,
  customerName,
  phone,
  consentText,
  programEnabled,
  branchId,
  onClose,
  onEnrolled,
}: {
  open: boolean;
  customerId: string;
  customerName: string;
  phone: string | null;
  consentText: string;
  programEnabled: boolean;
  branchId: string | null;
  onClose: () => void;
  onEnrolled: (member: LoyaltyMemberSummary) => void;
}) {
  const [agreed, setAgreed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setAgreed(false);
      setError(null);
    }
  }, [open]);

  const hasMobile = Boolean(phone?.trim());
  const blocked = !programEnabled
    ? "The rewards programme is off. An owner or manager can turn it on in Settings › Customer loyalty."
    : !hasMobile
      ? "Add a mobile number to this customer first. Codes to use points go to it."
      : null;

  async function enrol() {
    setSaving(true);
    setError(null);
    try {
      const member = await loyaltyApi.enrol(customerId, { consentText, ...(branchId ? { branchId } : {}) });
      onEnrolled(member);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't enrol the customer.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      canDismiss={!saving}
      title={`Enrol ${customerName} in rewards`}
      description="Points start from their next sale."
      footer={
        <ModalFooter>
          <ModalButton onClick={onClose} disabled={saving}>
            Cancel
          </ModalButton>
          <ModalButton variant="primary" onClick={enrol} loading={saving} disabled={!agreed || blocked !== null}>
            Enrol
          </ModalButton>
        </ModalFooter>
      }
    >
      <div className={css.form}>
        {error ? <Alert variant="error">{error}</Alert> : null}
        {blocked ? <Alert variant="warning">{blocked}</Alert> : null}
        <div className={css.readValue}>
          Mobile number
          <b>{hasMobile ? phone : "None on record"}</b>
          <span className={css.note}>Codes to use points go to this number. One member per number.</span>
        </div>
        <label className={css.consent}>
          <input
            type="checkbox"
            checked={agreed}
            onChange={(e) => setAgreed(e.target.checked)}
            disabled={blocked !== null}
          />
          <span>
            <span className={css.consentTitle}>The customer agrees</span>
            {consentText}
          </span>
        </label>
        <p className={css.note}>
          Their starting tier comes from what they spent in the last 12 months. Sales before today earn no points.
        </p>
      </div>
    </Modal>
  );
}
