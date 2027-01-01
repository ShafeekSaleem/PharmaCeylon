"use client";

import { useEffect, useState } from "react";
import { Alert } from "@/components/alert";
import { Modal, ModalButton, ModalFooter } from "@/components/ui";
import { apiJson } from "@/lib/auth-client";

/** Asks before a customer is deactivated or reactivated, then does it. Open while `customer` is set. */
export function CustomerStatusDialog({
  customer,
  onClose,
  onDone,
}: {
  customer: { id: string; fullName: string; isActive: boolean } | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
  }, [customer?.id]);

  if (!customer) return null;
  const { id, fullName, isActive } = customer;

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await apiJson(`/customers/${id}`, { method: "PATCH", body: JSON.stringify({ isActive: !isActive }) });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't change the customer");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      size="sm"
      onClose={onClose}
      canDismiss={!saving}
      title={isActive ? "Deactivate this customer?" : "Reactivate this customer?"}
      description={
        isActive
          ? `${fullName} won't show in the counter picker. Their history and anything they owe stay, and you can reactivate them later.`
          : `${fullName} will show in the counter picker again.`
      }
      footer={
        <ModalFooter>
          <ModalButton onClick={onClose} disabled={saving}>
            Cancel
          </ModalButton>
          <ModalButton variant={isActive ? "danger" : "primary"} onClick={save} loading={saving}>
            {isActive ? "Deactivate" : "Reactivate"}
          </ModalButton>
        </ModalFooter>
      }
    >
      {error ? <Alert variant="error">{error}</Alert> : null}
    </Modal>
  );
}
