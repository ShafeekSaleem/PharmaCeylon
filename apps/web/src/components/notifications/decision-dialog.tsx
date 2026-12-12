"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Alert } from "@/components/alert";
import { Modal, ModalButton } from "@/components/ui";
import {
  loadDecision,
  type LoadedDecision,
} from "@/lib/notification-decisions";
import type { DecisionAction } from "@/lib/notifications-client";
import css from "./decision-dialog.module.css";

/**
 * The confirm step for Approve / Reject on a notification (owner decision D1). It reads the
 * document fresh from its module, shows what is being decided, and calls the module's own
 * route; the API's refusals (self-approval, a changed document, no permission) show here.
 */
export function DecisionDialog({
  action,
  title,
  onClose,
  onDecided,
}: {
  /** The button that was pressed; null keeps the dialog closed. */
  action: DecisionAction | null;
  /** The notification's title, shown while the document loads. */
  title?: string;
  onClose: () => void;
  /** Called with the module's confirmation once the decision is made. */
  onDecided: (message: string) => void;
}) {
  const [decision, setDecision] = useState<LoadedDecision | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (!action) return;
    let cancelled = false;
    setDecision(null);
    setError(null);
    setReason("");
    setLoading(true);
    loadDecision(action)
      .then((loaded) => {
        if (!cancelled) setDecision(loaded);
      })
      .catch((reason: unknown) => {
        if (!cancelled)
          setError(
            reason instanceof Error
              ? reason.message
              : "Couldn’t load this decision.",
          );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [action]);

  const rejecting = action?.type === "reject";
  const blockedReject = rejecting && decision !== null && !decision.canReject;
  const needsReason = rejecting && decision?.rejectNeedsReason === true;

  async function confirm() {
    if (!decision || busy) return;
    setBusy(true);
    setError(null);
    try {
      const message = rejecting
        ? await decision.reject(reason.trim())
        : await decision.approve();
      onDecided(message);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "That didn’t go through. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  const heading = decision
    ? `${rejecting ? decision.rejectLabel : "Approve"}: ${decision.subject}`
    : rejecting
      ? "Reject"
      : "Approve";

  return (
    <Modal
      open={action !== null}
      onClose={onClose}
      title={heading}
      description={
        rejecting
          ? "The person who asked is told it was not approved."
          : "Same approval as on its own page. It is recorded under your name."
      }
      size="sm"
      footer={
        <div className={css.footer}>
          {decision ? (
            <Link
              href={decision.href}
              className={css.fullReview}
              onClick={onClose}
            >
              Open the full review
            </Link>
          ) : null}
          <div className={css.footerButtons}>
            <ModalButton onClick={onClose}>Cancel</ModalButton>
            <ModalButton
              variant={rejecting ? "danger" : "primary"}
              loading={busy}
              disabled={
                !decision ||
                loading ||
                blockedReject ||
                (needsReason && !reason.trim())
              }
              onClick={() => void confirm()}
            >
              {rejecting ? (decision?.rejectLabel ?? "Reject") : "Approve"}
            </ModalButton>
          </div>
        </div>
      }
    >
      {loading ? (
        <p className={css.muted}>Loading {title ?? "the document"}…</p>
      ) : null}
      {error ? <Alert variant="error">{error}</Alert> : null}
      {decision ? (
        <dl className={css.facts}>
          {decision.facts.map((fact) => (
            <div key={fact.label}>
              <dt>{fact.label}</dt>
              <dd>{fact.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {blockedReject ? (
        <p className={css.muted}>
          This was approved already. Open it to cancel it instead.
        </p>
      ) : null}
      {needsReason && !blockedReject ? (
        <label className={css.reason}>
          <span>Why (they will see this)</span>
          <textarea
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            rows={3}
            maxLength={500}
          />
        </label>
      ) : null}
    </Modal>
  );
}
