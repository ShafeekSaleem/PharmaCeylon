"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type {
  OfflineAssignmentView,
  OfflineCounterCardView,
  TerminalCounterView,
} from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import {
  FormField,
  Modal,
  ModalButton,
  ModalFooter,
  StatusBadge,
} from "@/components/ui";
import { IconAlertTriangle } from "@/components/icons";
import { branchTime } from "@/lib/branch-time";
import {
  healthSource,
  managerActionsText,
  offlineCounterFacts,
  pinChangedWarning,
  staffStateText,
} from "./offline-counter-facts";
import {
  counterFor,
  offlineCounterApi,
  refusal,
  waitingAuthorization,
  type Authorization,
} from "./offline-counter";
import css from "./counters.module.css";

const ACTIVATE_HINT =
  "Someone who may activate offline selling (an owner or manager by default) signs in on that computer while it is online and confirms it on This counter in PharmaCeylon POS.";

/** A counter's name with its computer, or plain words for a key that is no longer on a counter. */
function where(
  counters: readonly TerminalCounterView[],
  enrollmentId: string,
): string {
  const counter = counterFor(counters, enrollmentId);
  return counter
    ? `${counter.label} (${counter.terminal!.label})`
    : "a computer no longer enrolled here";
}

/**
 * W6 #68 Phase C (revised D13): which counter sells through an outage, and the authorization
 * waiting for activation at a counter. The web only authorizes; activation happens on the exact
 * computer, so the page says where to go rather than offering a button that would do it.
 */
export function OfflineCounterPanel({
  view,
  failed,
  counters,
  canAuthorize,
  timeZone,
  card = null,
  cardStaleSince = null,
  onRetry,
  onRevoke,
}: {
  view: OfflineAssignmentView | null;
  /** W6 #68 Phase C: the nominated counter's state; null while unread or with none nominated. */
  card?: OfflineCounterCardView | null;
  /** The last good read's time when a later read failed; null while the card is current. */
  cardStaleSince?: number | null;
  failed: boolean;
  counters: readonly TerminalCounterView[];
  canAuthorize: boolean;
  timeZone: string;
  onRetry: () => void;
  onRevoke: (authorization: Authorization) => void;
}) {
  if (failed)
    return (
      <section className={css.offlinePanel} aria-label="Offline counter">
        <p className={css.muted}>
          Couldn&apos;t check which counter sells offline.{" "}
          <button type="button" className={css.linkBtn} onClick={onRetry}>
            Try again
          </button>
        </p>
      </section>
    );
  if (!view) return null;

  const nomination = view.nomination;
  const waiting = waitingAuthorization(view);
  const stranded =
    waiting !== null && !counterFor(counters, waiting.targetEnrollmentId);
  return (
    <section
      className={css.offlinePanel}
      aria-labelledby="offline-counter-title"
    >
      <h3 id="offline-counter-title" className={css.offlineTitle}>
        Offline counter
      </h3>
      {nomination ? (
        <p>
          <strong>{where(counters, nomination.enrollmentId)}</strong> keeps
          selling through an internet outage. Activated{" "}
          {branchTime(nomination.activatedAt, timeZone)}
          {nomination.activatedByFullName
            ? ` by ${nomination.activatedByFullName}`
            : ""}
          .
        </p>
      ) : (
        <p>
          No counter sells offline at this branch yet.
          {canAuthorize && !waiting
            ? " Choose one from its card's menu: Make this the offline counter."
            : ""}
        </p>
      )}

      {nomination && card?.counter?.enrollmentId === nomination.enrollmentId ? (
        <OfflineCounterDetails
          card={card.counter}
          timeZone={timeZone}
          staleSince={cardStaleSince}
        />
      ) : null}

      {waiting ? (
        <div
          className={css.waiting}
          role="group"
          aria-label={
            stranded
              ? "Authorization that can't be activated"
              : "Waiting for activation"
          }
        >
          <div className={css.nameRow}>
            {stranded ? (
              <StatusBadge
                status="stranded"
                label="Can't be activated"
                variant="danger"
              />
            ) : (
              <StatusBadge
                status="waiting"
                label="Waiting for activation at the counter"
                variant="warning"
              />
            )}
          </div>
          <p>
            <strong>{where(counters, waiting.targetEnrollmentId)}</strong>,
            authorized {branchTime(waiting.authorizedAt, timeZone)}
            {waiting.authorizedByFullName
              ? ` by ${waiting.authorizedByFullName}`
              : ""}
            {waiting.authority === "delegated_manager"
              ? " (delegated by the owner)"
              : ""}
            : &ldquo;{waiting.reason}&rdquo;
          </p>
          {stranded ? (
            // Left over from before a revoke withdrew these with the key (W6 #68): nothing can
            // activate it, so say so rather than show it waiting.
            <p className={css.muted}>
              That computer&apos;s key was revoked or the computer retired, so
              this can never be activated. Revoke it, or choose another counter.
            </p>
          ) : (
            <p className={css.muted}>{ACTIVATE_HINT}</p>
          )}
          {nomination && !stranded ? (
            <p className={css.muted}>
              Until then the current offline counter keeps the role. The switch
              also waits for its offline permission to run out and its offline
              sales to reach the server or be reviewed: see{" "}
              <Link href="/settings/offline-selling">Offline selling</Link>.
            </p>
          ) : null}
          {canAuthorize ? (
            <div>
              <ModalButton
                variant="secondary"
                onClick={() => onRevoke(waiting)}
              >
                Revoke authorization
              </ModalButton>
            </div>
          ) : null}
        </div>
      ) : null}

      {!canAuthorize ? (
        <p className={css.muted}>
          Only an owner, or a manager the owner has delegated at this branch,
          can choose the offline counter.
        </p>
      ) : null}
    </section>
  );
}

/** Authorize one exact enrolled computer to become the offline counter, with a reason. */
export function AuthorizeOfflineModal({
  counter,
  view,
  counters,
  onClose,
  onDone,
  onStale,
}: {
  counter: TerminalCounterView | null;
  view: OfflineAssignmentView | null;
  counters: readonly TerminalCounterView[];
  onClose: () => void;
  onDone: (view: OfflineAssignmentView) => void;
  /** The page's view is out of date: re-read it. */
  onStale: () => void;
}) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One ID per opening: a resend after a lost response is a no-op on the server.
  const [authorizationId, setAuthorizationId] = useState("");
  useEffect(() => {
    setReason("");
    setError(null);
    if (counter) setAuthorizationId(crypto.randomUUID());
  }, [counter]);

  const terminal = counter?.terminal;
  const waiting = view ? waitingAuthorization(view) : null;

  async function confirm() {
    if (!counter || !terminal?.enrollmentId || !view || !reason.trim()) return;
    setBusy(true);
    setError(null);
    try {
      onDone(
        await offlineCounterApi.authorize({
          authorizationId,
          targetTerminalId: terminal.terminalId,
          targetEnrollmentId: terminal.enrollmentId,
          expectedNominationVersion: view.nominationVersion,
          reason: reason.trim(),
        }),
      );
    } catch (err) {
      const why = refusal(err, "Couldn't authorize the offline counter.");
      setError(why.text);
      if (why.stale) onStale();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={counter !== null}
      onClose={onClose}
      canDismiss={!busy}
      size="sm"
      title={`Make ${counter?.label ?? "this counter"} the offline counter?`}
      description={`This authorizes ${terminal?.label ?? "its computer"} only. It starts selling offline once someone activates it there.`}
      footer={
        <ModalFooter>
          <ModalButton variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </ModalButton>
          <ModalButton
            variant="primary"
            onClick={() => void confirm()}
            loading={busy}
            disabled={!reason.trim()}
          >
            Authorize
          </ModalButton>
        </ModalFooter>
      }
    >
      <p className={css.modalNote}>{ACTIVATE_HINT}</p>
      {view?.nomination ? (
        <p className={css.modalNote}>
          {where(counters, view.nomination.enrollmentId)} is the offline counter
          now and stays so until this one is activated. The switch also waits
          for its offline permission to run out and its offline sales to reach
          the server or be reviewed.
        </p>
      ) : null}
      {waiting ? (
        <p className={css.modalNote}>
          This replaces the authorization waiting at{" "}
          {where(counters, waiting.targetEnrollmentId)}.
        </p>
      ) : null}
      <FormField
        as="textarea"
        label="Reason"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        maxLength={500}
        rows={3}
        placeholder="e.g. Front counter has the UPS, so it keeps selling in a power cut"
      />
      {error ? <Alert variant="error">{error}</Alert> : null}
    </Modal>
  );
}

/** Withdraw an authorization nobody has activated yet. An activated counter is not affected. */
export function RevokeOfflineModal({
  authorization,
  counters,
  onClose,
  onDone,
}: {
  authorization: Authorization | null;
  counters: readonly TerminalCounterView[];
  onClose: () => void;
  onDone: (view: OfflineAssignmentView) => void;
}) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setReason("");
    setError(null);
  }, [authorization]);

  async function confirm() {
    if (!authorization || !reason.trim()) return;
    setBusy(true);
    setError(null);
    try {
      onDone(
        await offlineCounterApi.revoke(
          authorization.authorizationId,
          reason.trim(),
        ),
      );
    } catch (err) {
      setError(refusal(err, "Couldn't revoke the authorization.").text);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={authorization !== null}
      onClose={onClose}
      canDismiss={!busy}
      size="sm"
      title="Revoke this authorization?"
      description={
        authorization
          ? `${where(counters, authorization.targetEnrollmentId)} can no longer be activated as the offline counter. The current offline counter, if any, is not affected.`
          : undefined
      }
      footer={
        <ModalFooter>
          <ModalButton variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </ModalButton>
          <ModalButton
            variant="danger"
            onClick={() => void confirm()}
            loading={busy}
            disabled={!reason.trim()}
          >
            Revoke authorization
          </ModalButton>
        </ModalFooter>
      }
    >
      <FormField
        as="textarea"
        label="Reason"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        maxLength={500}
        rows={3}
        placeholder="e.g. Chose the wrong counter"
      />
      {error ? <Alert variant="error">{error}</Alert> : null}
    </Modal>
  );
}

type CardCounter = NonNullable<OfflineCounterCardView["counter"]>;

/**
 * W6 #68 Phase C: the offline counter's readiness — permission, stock snapshot, trusted time, disk,
 * backups, records not yet sent — and who can sign in there offline, warning about anyone whose
 * PIN changed since they last signed in on it.
 */
function OfflineCounterDetails({
  card,
  timeZone,
  staleSince = null,
}: {
  card: CardCounter;
  timeZone: string;
  staleSince?: number | null;
}) {
  const counterName = card.counterLabel ?? card.computerLabel;
  const rows = offlineCounterFacts(card, timeZone);
  // Signing in there once online fixes a changed PIN, unless the computer's key is gone.
  const changed = card.disabled
    ? []
    : card.staff.filter((s) => s.state === "pin_changed");
  return (
    <div className={css.offlineDetails}>
      {card.disabled ? (
        <p
          className={css.lostWarning}
          role="note"
          aria-label="Offline counter disabled"
        >
          <IconAlertTriangle size={14} aria-hidden="true" />
          <span>
            Its key was revoked or the computer retired, so it can&apos;t renew
            its permission. Choose another offline counter; the switch waits for
            this one&apos;s permission to run out and its sales to be reviewed.
          </span>
        </p>
      ) : null}
      <dl className={css.offlineFacts} aria-label="Offline counter readiness">
        {rows.map((row) => (
          <div key={row.id} className={css.offlineFact} data-tone={row.tone}>
            <dt>
              <span className={css.toneDot} aria-hidden="true" />
              {row.label}
            </dt>
            <dd>
              {row.tone === "failed" || row.tone === "warning" ? (
                <span className="pc-sr-only">
                  {row.tone === "failed" ? "Problem: " : "Check: "}
                </span>
              ) : null}
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
      <p className={css.muted}>{healthSource(card, timeZone)}</p>
      {staleSince !== null ? (
        // W6 #68 follow-up: a later read failed, so this is older than it looks.
        <p className={css.muted} role="status">
          Couldn&apos;t refresh this just now; it shows what was read at{" "}
          {branchTime(staleSince, timeZone)}. It tries again within a minute.
        </p>
      ) : null}

      {changed.map((s) => (
        <p key={s.staffUserId} className={css.lostWarning} role="note">
          <IconAlertTriangle size={14} aria-hidden="true" />
          <span>{pinChangedWarning(s.name, counterName)}</span>
        </p>
      ))}

      <div>
        <h4 className={css.offlineSubtitle}>
          {card.disabled
            ? "Who could sign in offline there"
            : "Who can sign in offline there"}
        </h4>
        {card.staff.length === 0 ? (
          <p className={css.muted}>
            Nobody yet. Each person signs in there once while it is online, with
            their PIN.
          </p>
        ) : (
          <ul
            className={css.staffList}
            aria-label="Staff on the offline counter"
          >
            {card.staff.map((s) => (
              <li key={s.staffUserId}>
                <span className={css.staffName}>
                  {s.name ?? "Someone no longer here"}
                </span>
                <StatusBadge
                  status={s.state}
                  label={staffStateText(s.state, card.disabled)}
                  variant={
                    card.disabled
                      ? "muted"
                      : s.state === "ready"
                        ? "success"
                        : s.state === "next_renewal"
                          ? "info"
                          : s.state === "pin_changed"
                            ? "warning"
                            : "muted"
                  }
                />
                {managerActionsText(s.offlineManagerActions) ? (
                  <span className={css.muted}>
                    {managerActionsText(s.offlineManagerActions)}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
