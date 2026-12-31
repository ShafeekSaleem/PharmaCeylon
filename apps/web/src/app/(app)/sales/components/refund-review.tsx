"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Alert } from "@/components/alert";
import {
  ActionButton,
  ApprovalEvidencePanel,
  CounterHandoff,
  Modal,
  ModalButton,
  ModalFooter,
} from "@/components/ui";
import { apiJson } from "@/lib/auth-client";
import { formatMoney } from "@/lib/money";
import { usePermissions } from "@/lib/permissions";
import { useAuth } from "@/lib/use-auth";
import { PAYMENT_METHOD_LABELS } from "../constants";
import type { SaleRefundRequest } from "../types";
import { formatDateTime } from "../utils";
import { SaleRef } from "./sale-ref";
import css from "../sales.module.css";

type Props = {
  requestId: string;
  /** The branch the request was raised at; every call pins it, even after a branch switch. */
  branchId: string;
  onClose: () => void;
  /** Approved or declined: the list and the tab count refresh. */
  onDecided: () => void;
  /** Opens the refund's sale in place of this review; closing the sale comes back to it. */
  onOpenSale?: (saleId: string) => void;
};

/**
 * A refund over the counter limit, reviewed in a sheet over the Needs a look list. Approving sends it
 * back to the counter to be paid out; declining cancels it for good. Both carry the approval
 * evidence the API checks, so a request that changed since it was opened is refused and
 * reloaded rather than approved blind.
 */
export function RefundReview({
  requestId,
  branchId,
  onClose,
  onDecided,
  onOpenSale,
}: Props) {
  const { user } = useAuth();
  const {
    canSelfApprove,
    permissionKeys,
    loading: permissionsLoading,
  } = usePermissions();
  const [review, setReview] = useState<SaleRefundRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Declining is final, so it takes a second, deliberate click (#157).
  const [confirmingDecline, setConfirmingDecline] = useState(false);
  const alive = useRef(true);
  const generation = useRef(0);
  const submitting = useRef(false);
  const approvalIds = useRef(new Map<string, string>());
  const headers = useCallback(() => ({ "x-branch-id": branchId }), [branchId]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    const mine = ++generation.current;
    setLoading(true);
    setError(null);
    try {
      const next = await apiJson<SaleRefundRequest>(
        `/sales/refund-requests/${encodeURIComponent(requestId)}`,
        { headers: headers() },
      );
      if (alive.current && mine === generation.current) setReview(next);
    } catch (err) {
      if (alive.current && mine === generation.current) {
        setReview(null);
        setError(
          err instanceof Error ? err.message : "Couldn't load this refund",
        );
      }
    } finally {
      if (alive.current && mine === generation.current) setLoading(false);
    }
  }, [headers, requestId]);

  useEffect(() => {
    setConfirmingDecline(false);
    setNotice(null);
    void load();
  }, [load]);

  async function decide(action: "approve" | "decline") {
    if (!review || submitting.current) return;
    const captured = review;
    let body: string | undefined;
    if (action === "approve") {
      if (!captured.approvalReview) return;
      const slot = `${captured.id}:${captured.approvalReview.expectedVersion}:${captured.approvalReview.expectedDigest}`;
      const approvalId = approvalIds.current.get(slot) ?? crypto.randomUUID();
      approvalIds.current.set(slot, approvalId);
      body = JSON.stringify({ approvalId, ...captured.approvalReview });
    }
    submitting.current = true;
    setBusy(true);
    setError(null);
    try {
      const next = await apiJson<SaleRefundRequest>(
        `/sales/refund-requests/${captured.id}/${action === "approve" ? "approve" : "cancel"}`,
        { method: "POST", headers: headers(), ...(body ? { body } : {}) },
      );
      if (!alive.current) return;
      setConfirmingDecline(false);
      setReview(next);
      setNotice(
        action === "approve"
          ? `${next.requestNumber} approved. The refund is waiting at the counter.`
          : `${next.requestNumber} declined. Nothing was refunded and the counter can't refund it.`,
      );
      onDecided();
    } catch (err) {
      if (!alive.current) return;
      setConfirmingDecline(false);
      // Old evidence is discarded: a stale, cancelled or refused request needs a fresh look.
      await load();
      if (!alive.current) return;
      setError(
        err instanceof Error
          ? err.message
          : action === "approve"
            ? "Couldn't approve this refund"
            : "Couldn't decline this refund",
      );
      onDecided();
    } finally {
      submitting.current = false;
      if (alive.current) setBusy(false);
    }
  }

  const open = review?.status === "prepared" || review?.status === "approved";
  const selfBlocked = review?.requester?.id === user?.id && !canSelfApprove;
  const mayAct =
    open && !permissionsLoading && permissionKeys.includes("returns.approve");
  const mayApprove =
    mayAct &&
    !review?.readyAtCounter &&
    !selfBlocked &&
    Boolean(review?.approvalReview);

  // Nothing until it is settled who may do what: a "Done" that turned into "Approve refund"
  // under the pointer could approve by accident.
  const settled = !permissionsLoading && !(loading && !review);
  const footer = !settled ? undefined : !mayAct ? (
    <ModalFooter>
      <ModalButton key="done" variant="primary" onClick={onClose}>
        Done
      </ModalButton>
    </ModalFooter>
  ) : confirmingDecline ? (
    <ModalFooter>
      <ModalButton
        key="keep"
        disabled={busy}
        onClick={() => setConfirmingDecline(false)}
      >
        Keep refund
      </ModalButton>
      <ModalButton
        key="confirm"
        variant="danger"
        disabled={busy || loading}
        onClick={() => void decide("decline")}
      >
        {busy ? "Declining…" : "Confirm decline"}
      </ModalButton>
    </ModalFooter>
  ) : (
    <ModalFooter>
      <ModalButton
        key="decline"
        disabled={busy || loading}
        onClick={() => setConfirmingDecline(true)}
      >
        Decline…
      </ModalButton>
      {mayApprove ? (
        <ModalButton
          key="approve"
          variant="primary"
          disabled={busy || loading}
          onClick={() => void decide("approve")}
        >
          {busy ? "Approving…" : "Approve refund"}
        </ModalButton>
      ) : null}
    </ModalFooter>
  );

  return (
    <Modal
      open
      onClose={onClose}
      variant="sheet"
      size="lg"
      title={
        review ? `Refund of ${formatMoney(review.amount)}` : "Refund to review"
      }
      description={review?.requestNumber}
      footer={footer}
    >
      <div className={css.sheetStack}>
        {loading && !review ? (
          <p className={css.sheetPending} role="status">
            Loading refund…
          </p>
        ) : null}
        {error ? <Alert variant="error">{error}</Alert> : null}
        {notice ? (
          <p className={css.notice} role="status">
            {notice}
          </p>
        ) : null}
        {!loading && !review ? (
          <ActionButton variant="secondary" onClick={() => void load()}>
            Retry
          </ActionButton>
        ) : null}
        {review ? (
          <>
            <p className={css.saleDetailsMeta}>
              Sale{" "}
              <SaleRef
                sale={{ id: review.saleId, invoiceNo: review.invoiceNo }}
                fallback="without a receipt number"
                onOpen={onOpenSale}
                // Leaving mid-answer would drop what the approval or decline came back with.
                disabled={busy}
              />
            </p>
            <div className={css.refundAsk}>
              <strong>{review.reason}</strong>
              <span className={css.panelNote}>
                Asked by{" "}
                {review.requester?.fullName ?? "someone at the counter"} on{" "}
                {formatDateTime(review.requestedAt)} · paid back as{" "}
                {review.refundMethod
                  ? PAYMENT_METHOD_LABELS[review.refundMethod]
                  : "the sale's own payment"}
              </span>
            </div>

            <h3 className={css.panelHeading}>Coming back</h3>
            <ul className={css.itemList}>
              {review.lines.map((line, index) => (
                <li
                  key={`${line.productId}:${line.batchId}:${index}`}
                  className={css.itemRow}
                >
                  <div className={css.itemMain}>
                    <span className={css.itemName}>
                      {line.productName ?? line.productId}
                    </span>
                    <span className={css.cellSub}>
                      {line.qty} × {formatMoney(line.unitPrice)}
                    </span>
                    <span className={css.itemBatch}>
                      Batch {line.batchNo ?? line.batchId} ·{" "}
                      {line.disposition === "quarantine"
                        ? "goes to quarantine"
                        : "back to the shelf"}
                    </span>
                  </div>
                </li>
              ))}
            </ul>

            <ApprovalEvidencePanel
              title="Refund approval"
              currentVersion={review.approvalVersion}
              approvedVersion={
                review.executionApprovalId ? review.approvalVersion : null
              }
              status={review.status}
              statusLabel={
                !open
                  ? review.status === "executed"
                    ? "Already refunded"
                    : "Declined"
                  : review.readyAtCounter
                    ? "Waiting at the counter"
                    : review.approvalRevoked
                      ? "Needs fresh approval"
                      : "Needs approval"
              }
              requester={
                review.requester
                  ? { name: review.requester.fullName, at: review.requestedAt }
                  : null
              }
              approver={
                review.approver
                  ? { name: review.approver.fullName, at: review.approvedAt }
                  : null
              }
              executor={
                review.executor
                  ? { name: review.executor.fullName, at: review.executedAt }
                  : null
              }
            />

            {confirmingDecline && open ? (
              <Alert variant="warning">
                Decline {review.requestNumber}? It is cancelled for good:
                nothing is refunded, and the counter can no longer refund it.
                Staff can prepare a new refund if needed.
              </Alert>
            ) : null}
            {selfBlocked && open && !review.readyAtCounter ? (
              <p className={css.panelNote}>
                You asked for this refund. Another approver must review it.
              </p>
            ) : null}
            {open && review.readyAtCounter ? (
              <CounterHandoff
                branchName="this branch"
                action="Refund the customer"
                whoCan={["Cashier", "Pharmacist", "Manager"]}
              />
            ) : open ? (
              <p className={css.panelNote}>
                After you approve, the counter pays it out. Refunds aren&apos;t
                paid from the web.
              </p>
            ) : null}
          </>
        ) : null}
      </div>
    </Modal>
  );
}
