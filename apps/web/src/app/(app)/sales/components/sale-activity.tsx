"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { formatMoney } from "@/lib/money";
import { PAYMENT_METHOD_LABELS } from "../constants";
import { addSaleNote, fetchSaleActivity } from "../services/sales-api";
import type { SaleActivityEntry } from "../types";
import { formatDateTime } from "../utils";
import css from "../sales.module.css";

const NOTE_MAX = 1000;

const TITLES: Record<string, string> = {
  "sale.posted": "Sold",
  "sale.offline_committed": "Sent from an offline counter",
  "sale.checkout_resolved": "Payment sorted out",
  "sale.discount_approved": "Discount approved",
  "sale.member_discount": "Member discount given",
  "sale.pharmacist_approved": "Pharmacist approved",
  "sale.pharmacist_pin_failed": "Pharmacist PIN refused",
  "sale.refund_prepared": "Refund asked for",
  "sale.refund_approved": "Refund approved",
  "sale.refund_cancelled": "Refund declined",
  "sale.refunded": "Refund paid out",
  "sale.voided": "Sale voided",
  "sale.receipt_reprinted": "Receipt printed again",
  "return.approved": "Return approved",
  "return.rejected": "Return rejected",
  "return.cancelled": "Return cancelled",
  "return.completed": "Goods came back",
  "sale.note": "Note",
};

function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}

function humanize(kind: string): string {
  const words = kind.split(".").pop()?.replace(/_/g, " ") ?? kind;
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The heading of one activity line, e.g. "Receipt printed again (2nd copy)". */
export function activityTitle(entry: SaleActivityEntry): string {
  const title = TITLES[entry.kind] ?? humanize(entry.kind);
  if (entry.kind === "sale.receipt_reprinted") {
    const count = Number(entry.details.count);
    return Number.isFinite(count) && count > 0
      ? `${title} (${ordinal(count + 1)} copy)`
      : title;
  }
  return title;
}

/**
 * Where a refund went: a till refund logs `[{ method, amount }]`, one part per way it was paid
 * back ("cash Rs 40.00 + card Rs 20.00"); one part reads as just the method.
 */
function refundedToWords(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (!Array.isArray(value)) return null;
  const parts = value.filter(
    (part): part is { method: string; amount?: string | number } =>
      Boolean(part) && typeof part === "object" && typeof (part as { method?: unknown }).method === "string",
  );
  if (!parts.length) return null;
  const label = (method: string) =>
    (PAYMENT_METHOD_LABELS[method as keyof typeof PAYMENT_METHOD_LABELS] ?? method).toLowerCase();
  if (parts.length === 1) return label(parts[0].method);
  return parts
    .map((part) => (part.amount !== undefined ? `${label(part.method)} ${formatMoney(part.amount)}` : label(part.method)))
    .join(" + ");
}

/** The second line: who, where and the one detail worth reading. */
export function activityDetail(entry: SaleActivityEntry): string | null {
  const parts: string[] = [];
  const { amount, refundTotal, reason, requestNumber, counterLabel, refundedTo, approverName } =
    entry.details;
  if (typeof requestNumber === "string") parts.push(requestNumber);
  // A till refund logs `refundTotal`; requests and returns log `amount`.
  const money = amount ?? refundTotal;
  if (typeof money === "string" || typeof money === "number") {
    parts.push(formatMoney(money));
  }
  const to = refundedToWords(refundedTo);
  if (to) parts.push(`to ${to}`);
  if (typeof counterLabel === "string" && counterLabel)
    parts.push(`at ${counterLabel}`);
  if (typeof approverName === "string" && approverName)
    parts.push(`approved by ${approverName}`);
  if (typeof reason === "string" && reason) parts.push(`“${reason}”`);
  return parts.length ? parts.join(" · ") : null;
}

type Props = { saleId: string };

/**
 * SH1 #530 PR 7: the Activity tab. Everything that happened to the sale — sold, refunds asked
 * and paid, voids, receipts printed again at a counter — with notes the team added. Notes are
 * append-only, so what someone wrote about a sale stays as they wrote it.
 */
export function SaleActivity({ saleId }: Props) {
  const [entries, setEntries] = useState<SaleActivityEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);
  const current = useRef(saleId);

  const load = useCallback(async () => {
    setError(null);
    try {
      const next = await fetchSaleActivity(saleId);
      if (current.current === saleId) setEntries(next);
    } catch (err) {
      if (current.current === saleId) {
        setError(
          err instanceof Error ? err.message : "Couldn't load the activity",
        );
      }
    }
  }, [saleId]);

  useEffect(() => {
    current.current = saleId;
    setEntries(null);
    setNote("");
    setNoteError(null);
    void load();
  }, [saleId, load]);

  async function save() {
    const body = note.trim();
    if (!body || saving) return;
    setSaving(true);
    setNoteError(null);
    try {
      const added = await addSaleNote(saleId, body);
      if (current.current !== saleId) return;
      setEntries((prev) => [added, ...(prev ?? [])]);
      setNote("");
    } catch (err) {
      setNoteError(
        err instanceof Error ? err.message : "Couldn't save the note",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <form
        className={css.noteForm}
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <label className={css.srOnly} htmlFor={`sale-note-${saleId}`}>
          Note for the team
        </label>
        <textarea
          id={`sale-note-${saleId}`}
          className={css.noteInput}
          placeholder="Add a note for the team…"
          rows={2}
          maxLength={NOTE_MAX}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
        <div className={css.noteActions}>
          <span className={css.panelNote}>
            Notes can&apos;t be edited later.
          </span>
          <button
            type="submit"
            className={css.primaryButton}
            disabled={!note.trim() || saving}
          >
            {saving ? "Saving…" : "Add note"}
          </button>
        </div>
        {noteError ? (
          <p className={css.panelError} role="alert">
            {noteError}
          </p>
        ) : null}
      </form>

      {error ? (
        <p className={css.panelError} role="alert">
          {error}{" "}
          <button
            type="button"
            className={css.linkButton}
            onClick={() => void load()}
          >
            Try again
          </button>
        </p>
      ) : entries === null ? (
        <p className={css.cellSub}>Loading activity…</p>
      ) : entries.length === 0 ? (
        <p className={css.cellSub}>Nothing recorded for this sale yet.</p>
      ) : (
        <ol className={css.activityList} aria-label="Sale activity">
          {entries.map((entry) => {
            const detail = activityDetail(entry);
            return (
              <li
                key={entry.id}
                className={`${css.activityItem}${entry.kind === "sale.note" ? ` ${css.activityNote}` : ""}`}
              >
                <span
                  className={`${css.activityDot} ${dotClass(entry.kind)}`}
                  aria-hidden
                />
                <div className={css.lookText}>
                  <span className={css.itemName}>{activityTitle(entry)}</span>
                  {entry.body ? (
                    <span className={css.activityBody}>{entry.body}</span>
                  ) : null}
                  {detail ? (
                    <span className={css.panelNote}>{detail}</span>
                  ) : null}
                  <span className={css.panelNote}>
                    {formatDateTime(entry.at)}
                    {entry.actor ? ` · ${entry.actor.fullName}` : ""}
                  </span>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}

function dotClass(kind: string): string {
  if (kind === "sale.voided" || kind === "sale.pharmacist_pin_failed")
    return css.lookDot_danger;
  if (
    kind.startsWith("sale.refund") ||
    kind.startsWith("return.") ||
    kind === "sale.receipt_reprinted"
  )
    return css.lookDot_warning;
  if (kind === "sale.note") return css.activityDot_note;
  return css.lookDot_muted;
}
