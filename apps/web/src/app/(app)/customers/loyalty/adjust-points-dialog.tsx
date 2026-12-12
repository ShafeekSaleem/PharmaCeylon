"use client";

import { useEffect, useMemo, useState } from "react";
import { DISPLAY_LOCALE, type LoyaltyMemberSummary } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { FormField, Modal, ModalButton, ModalFooter } from "@/components/ui";
import { randomUuid } from "@/lib/idempotency";
import { loyaltyApi } from "./loyalty-api";
import { formatPoints } from "./loyalty-display";
import css from "./loyalty.module.css";

const MAX_POINTS = 1_000_000;

/** What the dialog would post: signed whole points, or why it can't yet. */
export function adjustmentFor(
  direction: "add" | "remove",
  raw: string,
  reason: string,
  balance: number,
): { points: number } | { problem: string } {
  const n = Number(raw.replace(/[,\s]/g, ""));
  if (!raw.trim() || !Number.isInteger(n) || n <= 0) return { problem: "Enter a whole number of points." };
  if (n > MAX_POINTS) return { problem: `At most ${MAX_POINTS.toLocaleString(DISPLAY_LOCALE)} points at a time.` };
  if (direction === "remove" && n > Math.max(balance, 0)) {
    return { problem: `They have ${formatPoints(Math.max(balance, 0))} to remove.` };
  }
  if (reason.trim().length < 3) return { problem: "Say why, for the points history." };
  return { points: direction === "add" ? n : -n };
}

/**
 * C1 #397: add or remove points by hand, for managers and the owner. A reason is required and
 * shows in the points history and the audit log with the person's name. One request id per
 * opening, so a double click or a retry posts once.
 */
export function AdjustPointsDialog({
  open,
  customerId,
  customerName,
  balance,
  onClose,
  onDone,
}: {
  open: boolean;
  customerId: string;
  customerName: string;
  balance: number;
  onClose: () => void;
  onDone: (member: LoyaltyMemberSummary) => void;
}) {
  const [direction, setDirection] = useState<"add" | "remove">("add");
  const [points, setPoints] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useMemo(() => (open ? randomUuid() : ""), [open]);

  useEffect(() => {
    if (open) {
      setDirection("add");
      setPoints("");
      setReason("");
      setError(null);
    }
  }, [open]);

  const result = adjustmentFor(direction, points, reason, balance);
  const ready = "points" in result;
  const newBalance = ready ? balance + result.points : null;

  async function save() {
    if (!ready) return;
    setSaving(true);
    setError(null);
    try {
      const res = await loyaltyApi.adjust(customerId, { points: result.points, reason: reason.trim(), requestId });
      onDone(res.member);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't change the points.");
    } finally {
      setSaving(false);
    }
  }

  const count = ready ? Math.abs(result.points).toLocaleString(DISPLAY_LOCALE) : "";
  return (
    <Modal
      open={open}
      onClose={onClose}
      canDismiss={!saving}
      title="Adjust points"
      description={`${customerName} · balance ${formatPoints(balance)}`}
      footer={
        <ModalFooter>
          <ModalButton onClick={onClose} disabled={saving}>
            Cancel
          </ModalButton>
          <ModalButton variant="primary" onClick={save} loading={saving} disabled={!ready}>
            {ready ? `${direction === "add" ? "Add" : "Remove"} ${count} points` : "Adjust points"}
          </ModalButton>
        </ModalFooter>
      }
    >
      <div className={css.form}>
        {error ? <Alert variant="error">{error}</Alert> : null}
        <div className={css.segment} role="group" aria-label="Add or remove">
          <button type="button" aria-pressed={direction === "add"} onClick={() => setDirection("add")}>
            Add points
          </button>
          <button type="button" aria-pressed={direction === "remove"} onClick={() => setDirection("remove")}>
            Remove points
          </button>
        </div>
        <div className={css.grid2}>
          <FormField
            label="Points"
            inputMode="numeric"
            value={points}
            onChange={(e) => setPoints(e.target.value)}
          />
          <div className={css.readValue}>
            New balance
            <b>{newBalance === null ? "—" : formatPoints(newBalance)}</b>
          </div>
        </div>
        <FormField
          as="textarea"
          label="Reason"
          required
          hint="Shown in the points history and the audit log with your name."
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={3}
        />
        {!ready && (points.trim() || reason.trim()) ? <p className={css.note}>{result.problem}</p> : null}
        {direction === "add" ? <p className={css.note}>Added points expire like earned points.</p> : null}
      </div>
    </Modal>
  );
}
