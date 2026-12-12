"use client";

import { useEffect, useState } from "react";
import type { DailyWorkAssigneeCandidate, DailyWorkItem } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { Modal, ModalButton } from "@/components/ui";
import { ApiError } from "@/lib/api-error";
import { apiJson } from "@/lib/auth-client";
import { fetchNotificationTask, type AssignAction } from "@/lib/notifications-client";
import css from "./decision-dialog.module.css";

const INELIGIBLE_REASON: Record<string, string> = {
  requester_cannot_approve: "Raised this request",
  missing_permission: "Cannot approve this",
  account_disabled: "Account disabled",
  no_branch_role: "No role at this branch",
};

/**
 * N1 review: "Assign to" from a notification. The same Daily work assignment as on the
 * dashboard (owners and managers; the API decides who is eligible and refuses a stale change).
 * Assigning grants nobody approval rights.
 */
export function AssignDialog({
  notificationId,
  action,
  title,
  onClose,
  onAssigned,
}: {
  notificationId: string | null;
  action: AssignAction | null;
  title?: string;
  onClose: () => void;
  onAssigned: (message: string) => void;
}) {
  const [task, setTask] = useState<DailyWorkItem | null>(null);
  const [candidates, setCandidates] = useState<DailyWorkAssigneeCandidate[]>([]);
  const [assigneeId, setAssigneeId] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = Boolean(notificationId && action);
  const base = action ? `/dashboard/work/${encodeURIComponent(action.itemId)}` : "";
  const headers = action ? { "x-branch-id": action.branchId } : undefined;

  useEffect(() => {
    if (!notificationId || !action) return;
    let live = true;
    setTask(null);
    setCandidates([]);
    setError(null);
    setLoading(true);
    Promise.all([
      fetchNotificationTask(notificationId),
      apiJson<DailyWorkAssigneeCandidate[]>(`/dashboard/work/${encodeURIComponent(action.itemId)}/assignees`, {
        headers: { "x-branch-id": action.branchId },
      }),
    ])
      .then(([item, people]) => {
        if (!live) return;
        setTask(item);
        setCandidates(people);
        setAssigneeId(item.assignee?.id ?? "");
      })
      .catch((err: unknown) => {
        if (live) setError(err instanceof Error ? err.message : "Couldn’t load this task.");
      })
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [notificationId, action]);

  async function save() {
    if (!task || busy) return;
    setBusy(true);
    setError(null);
    try {
      await apiJson<DailyWorkItem>(`${base}/assignment`, {
        method: "PUT",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ assigneeId: assigneeId || null, expectedVersion: task.assignmentVersion }),
      });
      const person = candidates.find((candidate) => candidate.id === assigneeId);
      onAssigned(person ? `Assigned to ${person.name}.` : "Task unassigned.");
    } catch (err) {
      setError(
        err instanceof ApiError && (err.status === 409 || err.code === "assignment_conflict")
          ? "Someone else just changed this task. Close and try again."
          : err instanceof Error
            ? err.message
            : "That didn’t go through. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  const unchanged = assigneeId === (task?.assignee?.id ?? "");
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={task ? `Assign: ${task.title} ${task.reference}` : "Assign"}
      description="Assigning does not give anyone approval rights or change who raised the request."
      size="sm"
      footer={
        <div className={css.footerButtons}>
          <ModalButton onClick={onClose}>Cancel</ModalButton>
          <ModalButton
            variant="primary"
            loading={busy}
            disabled={!task || loading || unchanged || !task.canAssign}
            onClick={() => void save()}
          >
            {assigneeId ? "Assign" : "Unassign"}
          </ModalButton>
        </div>
      }
    >
      {loading ? <p className={css.muted}>Loading {title ?? "the task"}…</p> : null}
      {error ? <Alert variant="error">{error}</Alert> : null}
      {task && !task.canAssign ? (
        <Alert variant="info">Only the branch’s owners and managers can assign this task.</Alert>
      ) : null}
      {task && task.canAssign ? (
        <label className={css.reason}>
          Assigned to
          <select
            aria-label="Assign to"
            value={assigneeId}
            disabled={busy}
            onChange={(event) => setAssigneeId(event.target.value)}
          >
            <option value="">Unassigned</option>
            {candidates.map((candidate) => (
              <option key={candidate.id} value={candidate.id} disabled={!candidate.eligible}>
                {candidate.name} · {candidate.role}
                {!candidate.eligible && candidate.reason
                  ? ` (${INELIGIBLE_REASON[candidate.reason] ?? candidate.reason})`
                  : ""}
              </option>
            ))}
          </select>
        </label>
      ) : null}
    </Modal>
  );
}
