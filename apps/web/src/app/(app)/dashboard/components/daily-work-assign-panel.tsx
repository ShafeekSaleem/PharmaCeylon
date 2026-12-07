"use client";

import { useEffect, useState } from "react";
import type {
  DailyWorkAssigneeCandidate,
  DailyWorkAssignmentConflict,
  DailyWorkItem,
} from "@pharmaceylon/shared";
import { apiJson } from "@/lib/auth-client";
import { ApiError } from "@/lib/api-error";
import css from "./daily-work.module.css";

const LEVELS: Array<{ value: 0 | 1 | 2; label: string }> = [
  { value: 0, label: "Urgent" },
  { value: 1, label: "High" },
  { value: 2, label: "Normal" },
];

const INELIGIBLE_REASON: Record<string, string> = {
  requester_cannot_approve: "Raised this request",
  missing_permission: "Cannot approve this",
  account_disabled: "Account disabled",
  no_branch_role: "No role at this branch",
};

type Props = {
  item: DailyWorkItem;
  /** Called with the server's fresh copy after a successful change. */
  onUpdated: (item: DailyWorkItem) => void;
};

/** The 409 body: the server's current assignment state for this task. */
type Conflict = Partial<Omit<DailyWorkAssignmentConflict, "code">>;

/**
 * The item as the server now has it after a conflict. Every field the 409 carries replaces
 * ours, so the drawer shows the other person's change and a retry is made against it rather
 * than silently overwriting it under the new version.
 */
export function mergeConflict(item: DailyWorkItem, conflict: Conflict): DailyWorkItem {
  const next = { ...item };
  if (conflict.assignmentVersion !== undefined) next.assignmentVersion = conflict.assignmentVersion;
  if (conflict.assignee !== undefined) next.assignee = conflict.assignee;
  if (conflict.priority !== undefined) next.priority = conflict.priority;
  if (conflict.priorityOverride !== undefined) next.priorityOverride = conflict.priorityOverride;
  return next;
}

function errorText(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 409 || err.code === "assignment_conflict") {
      return "Someone else just changed this task. It has been refreshed; check it and try again.";
    }
    return err.message;
  }
  return "Could not save the change. Try again.";
}

/**
 * Owner/manager assignment and priority override for one Daily work task (W11 #145).
 * The API is authoritative: assigning grants no approval rights and the picker only
 * enables staff the server says are eligible. A priority change always needs a reason.
 */
export function DailyWorkAssignPanel({ item, onUpdated }: Props) {
  const [candidates, setCandidates] = useState<DailyWorkAssigneeCandidate[]>([]);
  const [assigneeId, setAssigneeId] = useState(item.assignee?.id ?? "");
  const [level, setLevel] = useState<0 | 1 | 2>(item.priority);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const base = `/dashboard/work/${encodeURIComponent(item.id)}`;

  useEffect(() => {
    setAssigneeId(item.assignee?.id ?? "");
    setLevel(item.priority);
    setReason("");
  }, [item.id, item.assignee?.id, item.priority, item.assignmentVersion]);

  useEffect(() => {
    if (!item.canAssign) return;
    let live = true;
    apiJson<DailyWorkAssigneeCandidate[]>(`${base}/assignees`)
      .then((rows) => live && setCandidates(rows))
      .catch((err) => live && setError(errorText(err)));
    return () => {
      live = false;
    };
  }, [base, item.canAssign]);

  if (!item.canAssign) return null;

  async function save(path: string, body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const next = await apiJson<DailyWorkItem>(`${base}/${path}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, expectedVersion: item.assignmentVersion }),
      });
      onUpdated(next);
    } catch (err) {
      setError(errorText(err));
      const conflict = err instanceof ApiError ? (err.body as Conflict | null) : null;
      if (conflict?.assignmentVersion !== undefined) {
        // Stale: show the server's current assignee and priority, not ours.
        onUpdated(mergeConflict(item, conflict));
      }
    } finally {
      setBusy(false);
    }
  }

  const assigneeChanged = assigneeId !== (item.assignee?.id ?? "");
  const priorityChanged = level !== item.priority;
  const hasOverride = item.priorityOverride !== null;

  return (
    <section className={css.assignPanel} aria-label="Assignment and priority">
      <label className={css.eyebrow} htmlFor="dw-assignee">
        Assigned to
      </label>
      <select
        id="dw-assignee"
        value={assigneeId}
        disabled={busy}
        onChange={(e) => setAssigneeId(e.target.value)}
      >
        <option value="">Unassigned</option>
        {candidates.map((c) => (
          <option key={c.id} value={c.id} disabled={!c.eligible}>
            {c.name} · {c.role}
            {!c.eligible && c.reason ? ` (${INELIGIBLE_REASON[c.reason] ?? c.reason})` : ""}
          </option>
        ))}
      </select>
      <button
        type="button"
        className={css.taskAction}
        disabled={busy || !assigneeChanged}
        onClick={() => save("assignment", { assigneeId: assigneeId || null })}
      >
        {assigneeId ? "Save assignment" : "Unassign"}
      </button>
      <p className={css.note}>
        Assigning does not give anyone approval rights or change who raised the request.
      </p>

      <label className={css.eyebrow} htmlFor="dw-priority">
        Priority
      </label>
      <select
        id="dw-priority"
        value={level}
        disabled={busy}
        onChange={(e) => setLevel(Number(e.target.value) as 0 | 1 | 2)}
      >
        {LEVELS.map((l) => (
          <option key={l.value} value={l.value}>
            {l.label}
            {l.value === item.priorityAuto ? " (automatic)" : ""}
          </option>
        ))}
      </select>
      <input
        type="text"
        aria-label="Reason for priority change"
        placeholder="Reason (required)"
        maxLength={500}
        value={reason}
        disabled={busy}
        onChange={(e) => setReason(e.target.value)}
      />
      <button
        type="button"
        className={css.taskAction}
        disabled={busy || !priorityChanged || reason.trim() === ""}
        onClick={() => save("priority", { level, reason: reason.trim() })}
      >
        Save priority
      </button>
      {hasOverride ? (
        <>
          <p className={css.note}>
            Set by {item.priorityOverride!.setBy.name}: {item.priorityOverride!.reason}
          </p>
          <button
            type="button"
            className={css.taskAction}
            disabled={busy}
            onClick={() => save("priority", { level: null })}
          >
            Reset to automatic
          </button>
        </>
      ) : null}
      <p className={css.note}>Overdue work still sorts first and blocked work last.</p>
      {error ? (
        <p className={css.note} role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
