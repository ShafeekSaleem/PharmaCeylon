"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CUSTOMER_PAYMENT_METHODS,
  CUSTOMER_PAYMENT_METHOD_LABELS,
  type CustomerPaymentMethod,
  type RecordCustomerPaymentResult,
} from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { FormField, Modal, ModalButton, ModalFooter } from "@/components/ui";
import { randomUuid } from "@/lib/idempotency";
import { formatDate, formatMoney } from "../utils";
import { paymentsApi } from "./payments-api";
import { fromCents, paymentPlan, toCents, type UnpaidSale } from "./payments-display";
import css from "./payments.module.css";

export type PaymentSale = UnpaidSale & { soldAt: string };

/**
 * Record a customer paying back credit, on the web. It pays the oldest unpaid sales first, or the
 * sales staff choose. Cash taken here doesn't go into a counter drawer, and at a branch live on
 * PharmaCeylon POS the API refuses it (TERMINAL_REQUIRED, shown as the usual counter message); the
 * counter's own Take a payment does that. One request id per opening, so a double click or a retry records it once.
 */
export function TakePaymentDialog({
  open,
  elevated = false,
  customerId,
  customerName,
  owes,
  sales,
  onClose,
  onDone,
}: {
  open: boolean;
  /** Opened over a customer's sheet. */
  elevated?: boolean;
  customerId: string;
  customerName: string;
  owes: string;
  /** The customer's unpaid credit sales, oldest first. */
  sales: PaymentSale[];
  onClose: () => void;
  onDone: (result: RecordCustomerPaymentResult) => void;
}) {
  const [mode, setMode] = useState<"oldest" | "choose">("oldest");
  const [amount, setAmount] = useState("");
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [method, setMethod] = useState<CustomerPaymentMethod>("cash");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useMemo(() => (open ? randomUuid() : ""), [open]);

  useEffect(() => {
    if (open) {
      setMode("oldest");
      setAmount("");
      setChosen({});
      setMethod("cash");
      setReference("");
      setNotes("");
      setError(null);
    }
  }, [open]);

  const plan = paymentPlan(mode, amount, owes, sales, chosen);
  const ready = "amount" in plan;
  const owesAfter = ready ? fromCents((toCents(owes) ?? 0) - (toCents(plan.amount) ?? 0)) : null;
  const typed = mode === "oldest" ? amount.trim() !== "" : Object.values(chosen).some((v) => v.trim() !== "");

  async function save() {
    if (!ready) return;
    setSaving(true);
    setError(null);
    try {
      const result = await paymentsApi.record(customerId, {
        requestId,
        amount: plan.amount,
        method,
        reference: reference.trim() || undefined,
        notes: notes.trim() || undefined,
        allocations: plan.allocations,
      });
      onDone(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't record the payment.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      elevated={elevated}
      onClose={onClose}
      canDismiss={!saving}
      title="Take a payment"
      description={`${customerName} · owes ${formatMoney(owes)}`}
      footer={
        <ModalFooter>
          <ModalButton onClick={onClose} disabled={saving}>
            Cancel
          </ModalButton>
          <ModalButton variant="primary" onClick={save} loading={saving} disabled={!ready}>
            {ready ? `Record ${formatMoney(plan.amount)}` : "Record payment"}
          </ModalButton>
        </ModalFooter>
      }
    >
      <div className={css.form}>
        {error ? <Alert variant="error">{error}</Alert> : null}
        <div className={css.segment} role="group" aria-label="Which sales it pays">
          <button type="button" aria-pressed={mode === "oldest"} onClick={() => setMode("oldest")}>
            Oldest sales first
          </button>
          <button type="button" aria-pressed={mode === "choose"} onClick={() => setMode("choose")}>
            Choose sales
          </button>
        </div>

        {mode === "oldest" ? (
          <div className={css.amountRow}>
            <FormField
              label="Amount (LKR)"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
            <button type="button" className={css.fillButton} onClick={() => setAmount(owes)}>
              All of it
            </button>
          </div>
        ) : (
          <div className={css.saleRows} role="group" aria-label="Amount against each sale">
            {sales.map((sale) => (
              <label key={sale.id} className={css.saleRow}>
                <span>
                  {sale.invoiceNo}
                  <span className={css.saleMeta}>
                    {formatDate(sale.soldAt)} · {formatMoney(sale.unpaidAmount)} left
                  </span>
                </span>
                <input
                  inputMode="decimal"
                  aria-label={`Amount for ${sale.invoiceNo}`}
                  value={chosen[sale.id] ?? ""}
                  onChange={(e) => setChosen((c) => ({ ...c, [sale.id]: e.target.value }))}
                />
              </label>
            ))}
          </div>
        )}

        <div>
          <span className={css.fieldLabel}>Paid by</span>
          <div className={css.segment} role="group" aria-label="Paid by">
            {CUSTOMER_PAYMENT_METHODS.map((m) => (
              <button key={m} type="button" aria-pressed={method === m} onClick={() => setMethod(m)}>
                {CUSTOMER_PAYMENT_METHOD_LABELS[m]}
              </button>
            ))}
          </div>
        </div>
        <FormField
          label={method === "cash" ? "Reference (optional)" : "Reference"}
          hint={method === "cash" ? undefined : "Card slip or wallet transaction number"}
          value={reference}
          onChange={(e) => setReference(e.target.value)}
          maxLength={128}
        />
        <FormField as="textarea" label="Notes (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={500} />
        {!ready && typed ? <p className={css.note}>{plan.problem}</p> : null}
        <div className={css.result} aria-live="polite">
          <span>Owes after</span>
          <b>{owesAfter === null ? "—" : formatMoney(owesAfter)}</b>
        </div>
        {method === "cash" ? (
          <p className={css.note}>Cash taken here isn&apos;t added to a counter drawer. At a branch on PharmaCeylon POS, take cash at the counter.</p>
        ) : null}
      </div>
    </Modal>
  );
}
