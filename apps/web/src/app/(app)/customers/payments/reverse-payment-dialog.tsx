"use client";

import { useEffect, useState } from "react";
import type { CustomerPaymentView } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { FormField, Modal, ModalButton, ModalFooter } from "@/components/ui";
import { formatMoney } from "../utils";
import { paymentsApi } from "./payments-api";
import css from "./payments.module.css";

/**
 * Reverse a payment taken by mistake, for managers and the owner. The payment stays in the history,
 * marked reversed, and what it paid goes back on what the customer owes.
 */
export function ReversePaymentDialog({
  customerId,
  payment,
  onClose,
  onDone,
}: {
  customerId: string;
  payment: CustomerPaymentView | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setReason("");
    setError(null);
  }, [payment?.id]);

  const ready = reason.trim().length >= 3;

  async function save() {
    if (!payment || !ready) return;
    setSaving(true);
    setError(null);
    try {
      await paymentsApi.reverse(customerId, payment.id, reason.trim());
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't reverse the payment.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={payment !== null}
      onClose={onClose}
      canDismiss={!saving}
      title="Reverse payment"
      description={payment ? `${payment.paymentNo} · ${formatMoney(payment.amount)}` : undefined}
      footer={
        <ModalFooter>
          <ModalButton onClick={onClose} disabled={saving}>
            Keep it
          </ModalButton>
          <ModalButton variant="danger" onClick={save} loading={saving} disabled={!ready}>
            Reverse payment
          </ModalButton>
        </ModalFooter>
      }
    >
      <div className={css.form}>
        {error ? <Alert variant="error">{error}</Alert> : null}
        <p className={css.note}>
          What it paid goes back on what the customer owes. Return the money to them yourself if it was handed over.
        </p>
        <FormField
          as="textarea"
          label="Reason"
          required
          hint="Kept with the payment and in the audit log with your name."
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={3}
          maxLength={500}
        />
      </div>
    </Modal>
  );
}
