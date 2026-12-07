"use client";

import { useEffect, useState } from "react";
import type { DailyWorkItem } from "@pharmaceylon/shared";
import { apiJson } from "@/lib/auth-client";
import { ApiError } from "@/lib/api-error";
import { mergeConflict } from "./daily-work-assign-panel";
import css from "./daily-work.module.css";

type Props = {
  item: DailyWorkItem;
  onUpdated: (item: DailyWorkItem) => void;
};

function errorText(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === "already_escalated") return "This task is already marked urgent.";
    if (err.status === 409 || err.code === "assignment_conflict") {
      return "Someone else just changed this task. It has been refreshed; check it and try again.";
    }
    return err.message;
  }
  return "Could not escalate. Try again.";
}

/**
 * Escalate (W11 #145, decision 7 Dec 2026): anyone who can see the task asks the branch's owners
 * and managers for help. It marks the task urgent with the reason and notifies them; it never
 * approves or completes anything.
 */
export function DailyWorkEscalatePanel({ item, onUpdated }: Props) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    setOpen(false);
    setReason("");
    setError(null);
    setDone(false);
  }, [item.id]);

  const alreadyUrgent = item.priorityOverride?.level === 0;

  async function escalate() {
    setBusy(true);
    setError(null);
    try {
      const next = await apiJson<DailyWorkItem>(
        `/dashboard/work/${encodeURIComponent(item.id)}/escalate`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason: reason.trim(), expectedVersion: item.assignmentVersion }),
        },
      );
      setDone(true);
      setOpen(false);
      setReason("");
      onUpdated(next);
    } catch (err) {
      setError(errorText(err));
      const body = err instanceof ApiError ? (err.body as Parameters<typeof mergeConflict>[1] | null) : null;
      if (body?.assignmentVersion !== undefined) onUpdated(mergeConflict(item, body));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={css.assignPanel} aria-label="Escalate">
      {done ? (
        <p className={css.note} role="status">
          Escalated. The branch&apos;s owners and managers have been told.
        </p>
      ) : alreadyUrgent ? (
        <p className={css.note}>Marked urgent. Escalate is not needed.</p>
      ) : open ? (
        <>
          <input
            type="text"
            aria-label="Why does this need help?"
            placeholder="Why does this need help? (required)"
            value={reason}
            maxLength={500}
            disabled={busy}
            onChange={(e) => setReason(e.target.value)}
          />
          <button
            type="button"
            className={css.taskAction}
            disabled={busy || reason.trim() === ""}
            onClick={escalate}
          >
            Escalate to owners and managers
          </button>
          <button type="button" className={css.clearFilters} onClick={() => setOpen(false)}>
            Cancel
          </button>
        </>
      ) : (
        <button type="button" className={css.taskAction} onClick={() => setOpen(true)}>
          Escalate
        </button>
      )}
      {error ? (
        <p className={css.note} role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
