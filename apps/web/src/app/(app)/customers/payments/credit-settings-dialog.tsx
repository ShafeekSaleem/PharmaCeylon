"use client";

import { useEffect, useState } from "react";
import { Alert } from "@/components/alert";
import { FormField, Modal, ModalButton, ModalFooter, ToggleSwitch } from "@/components/ui";
import { formatMoney } from "../utils";
import { paymentsApi } from "./payments-api";
import { creditPlan, creditRoom } from "./payments-display";
import css from "./payments.module.css";

/**
 * Allow or stop credit for one customer, and set the most they may owe, for managers and the
 * owner. Stopping credit doesn't touch what they already owe; it only stops new credit sales.
 */
export function CreditSettingsDialog({
  open,
  customerId,
  customerName,
  creditAllowed,
  creditLimit,
  owes,
  onClose,
  onDone,
}: {
  open: boolean;
  customerId: string;
  customerName: string;
  creditAllowed: boolean;
  creditLimit: string | null;
  owes: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [allowed, setAllowed] = useState(creditAllowed);
  const [limit, setLimit] = useState(creditLimit ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setAllowed(creditAllowed);
      setLimit(creditLimit ? String(Number(creditLimit)) : "");
      setError(null);
    }
  }, [open, creditAllowed, creditLimit]);

  const plan = creditPlan(allowed, limit);
  const ready = !("problem" in plan);
  const room = ready ? creditRoom(owes, plan.creditLimit) : null;

  async function save() {
    if (!ready) return;
    setSaving(true);
    setError(null);
    try {
      await paymentsApi.setCredit(customerId, plan);
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save the credit settings.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      canDismiss={!saving}
      title="Credit settings"
      description={`${customerName} · owes ${formatMoney(owes)}`}
      footer={
        <ModalFooter>
          <ModalButton onClick={onClose} disabled={saving}>
            Cancel
          </ModalButton>
          <ModalButton variant="primary" onClick={save} loading={saving} disabled={!ready}>
            Save
          </ModalButton>
        </ModalFooter>
      }
    >
      <div className={css.form}>
        {error ? <Alert variant="error">{error}</Alert> : null}
        <div className={css.switchRow}>
          <span>
            <b>Allow sales on credit</b>
            <span className={css.saleMeta}>Off stops new credit. What they owe stays owed.</span>
          </span>
          <ToggleSwitch checked={allowed} onChange={setAllowed} label="Allow sales on credit" />
        </div>
        {allowed ? (
          <FormField
            label="Credit limit (LKR)"
            inputMode="decimal"
            hint="The most they may owe at once. Leave blank for no limit."
            value={limit}
            onChange={(e) => setLimit(e.target.value)}
          />
        ) : null}
        {"problem" in plan ? <p className={css.note}>{plan.problem}</p> : null}
        {room ? (
          <div className={css.result}>
            <span>{room.over ? "Over the limit by" : "Left to spend"}</span>
            <b>{formatMoney(room.amount)}</b>
          </div>
        ) : null}
        {room?.over ? (
          <p className={css.note}>They already owe more than this limit, so no new credit sale will go through until they pay.</p>
        ) : null}
      </div>
    </Modal>
  );
}
