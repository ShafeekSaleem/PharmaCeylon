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
    ? "Rewards are switched off. An owner or manager can turn them on in Settings."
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
      setError(e instanceof Error ? e.message : "Couldn't sign the customer up.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      canDismiss={!saving}
      title="Join rewards"
      description={[customerName, phone?.trim()].filter(Boolean).join(" · ")}
      footer={
        <ModalFooter>
          <ModalButton onClick={onClose} disabled={saving}>
            Cancel
          </ModalButton>
          <ModalButton variant="primary" onClick={enrol} loading={saving} disabled={!agreed || blocked !== null}>
            Join rewards
          </ModalButton>
        </ModalFooter>
      }
    >
      <div className={css.form}>
        {error ? <Alert variant="error">{error}</Alert> : null}
        {blocked ? <Alert variant="warning">{blocked}</Alert> : null}
        <div>
          <span className={css.fieldLabel}>Read this to the customer</span>
          <blockquote className={css.consent}>{consentText}</blockquote>
        </div>
        <label className={css.check}>
          <input
            type="checkbox"
            checked={agreed}
            onChange={(e) => setAgreed(e.target.checked)}
            disabled={blocked !== null}
          />
          The customer heard this and agreed
        </label>
        <p className={css.note}>
          {hasMobile ? `Codes to use points go to ${phone}, one member per number. ` : ""}Their first tier comes from the
          last 12 months, and points start with their next sale.
        </p>
      </div>
    </Modal>
  );
}
