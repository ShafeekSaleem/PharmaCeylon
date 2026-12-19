"use client";

import { useState } from "react";
import { ModalButton } from "@/components/ui";
import type { PurchaseOrderDetail } from "../types";
import { formatDateTime } from "../utils";
import css from "../purchasing.module.css";

/** The longest answer the API keeps (`SEND_BACK_TEXT_MAX`). */
export const SEND_BACK_ANSWER_MAX = 500;

type Props = {
  order: Pick<PurchaseOrderDetail, "status" | "sentBack">;
  /** May edit and resend the order (`purchasing.manage`). */
  canResubmit: boolean;
  busy: boolean;
  onResubmit: (answer: string) => void;
};

/**
 * Phone Phase 2 "Send back with a question": an approver returned the order to draft with a
 * question. While it is a draft, whoever works on it reads the question here, edits the order if
 * needed and sends it for approval again with an optional answer. Once resubmitted, the approver
 * sees the question and the answer above the order.
 */
export function SentBackBanner({ order, canResubmit, busy, onResubmit }: Props) {
  const [answer, setAnswer] = useState("");
  const sentBack = order.sentBack;
  if (!sentBack) return null;
  const who = sentBack.by.fullName || "An approver";
  const waiting = order.status === "draft";
  if (!waiting && order.status !== "pending_approval") return null;

  return (
    <section className={css.heldBanner} aria-labelledby="sent-back-title">
      <div className={css.heldBannerHead}>
        <div>
          <h3 id="sent-back-title" className={css.heldBannerTitle}>
            {waiting ? "Sent back with a question" : "Sent back, answered and sent again"}
          </h3>
          <p className={css.heldBannerMeta}>
            {who} asked · {formatDateTime(sentBack.at)}
          </p>
        </div>
      </div>
      <p className={css.sentBackQuestion}>{sentBack.question}</p>
      {!waiting && sentBack.answer ? (
        <p className={css.heldBannerMeta}>
          Answer: <span className={css.sentBackAnswer}>{sentBack.answer}</span>
        </p>
      ) : null}
      {waiting ? (
        canResubmit ? (
          <>
            <label className={css.fieldLabel} htmlFor="sent-back-answer">
              Your answer (optional)
            </label>
            <textarea
              id="sent-back-answer"
              className={css.textarea}
              value={answer}
              maxLength={SEND_BACK_ANSWER_MAX}
              onChange={(event) => setAnswer(event.target.value)}
              disabled={busy}
              rows={2}
            />
            <div className={css.heldBannerActions}>
              <ModalButton variant="primary" onClick={() => onResubmit(answer.trim())} disabled={busy}>
                Send for approval again
              </ModalButton>
            </div>
          </>
        ) : (
          <p className={css.heldBannerMeta}>
            It goes back for approval once someone who manages purchasing answers it.
          </p>
        )
      ) : null}
    </section>
  );
}
