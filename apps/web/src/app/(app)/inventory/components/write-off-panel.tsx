"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CounterHandoff, ModalButton, NeedsFreshApproval, type LastApproval } from "@/components/ui";
import { apiJson } from "@/lib/auth-client";
import { useAuth } from "@/lib/use-auth";
import { useBranchRollout } from "@/lib/branch-rollout";
import { formatMoney } from "@/lib/money";
import { usePermissions } from "@/lib/permissions";
import { ConfirmDialog } from "../../products/components/confirm-dialog";
import { useInventoryAccess } from "../hooks/use-inventory-access";
import css from "../inventory.module.css";

/** What a held write-off can be corrected to; increases are never held. */
const WRITE_OFF_KINDS = [
  { value: "damaged", label: "Damaged" },
  { value: "expired", label: "Expired" },
  { value: "lost", label: "Lost or missing" },
  { value: "correction", label: "Correction" },
] as const;
type WriteOffKind = (typeof WRITE_OFF_KINDS)[number]["value"];

type HeldWriteOff = {
  id: string;
  kind: string;
  status: "awaiting_approval" | "approved" | "accepted" | "rejected";
  approvalReview: { expectedVersion: number; expectedDigest: string };
  executionApprovalId: string | null;
  /** Its most recent approval; `changed` means it was approved and has since been corrected. */
  lastApproval?: LastApproval;
  kindLabel: string;
  qty: number;
  value: string | null;
  note: string | null;
  requestReason?: string | null;
  fromQuarantine?: boolean;
  product: { id: string; sku: string; name: string };
  batch: { id: string; batchNo: string };
  requester: { id: string; fullName: string };
  requestedAt: string;
};

type Correction = { qty: string; kind: WriteOffKind; fromQuarantine: boolean; note: string };

/**
 * Quantity, what happened and "from quarantine" are what gets written off; the note is not —
 * except on a correction, where the note is the reason the write-off posts with.
 */
export function correctionIsMaterial(row: HeldWriteOff, draft: Correction): boolean {
  const note = draft.note.trim() || null;
  return Number(draft.qty) !== row.qty || draft.kind !== row.kind
    || draft.fromQuarantine !== (row.fromQuarantine === true)
    || (draft.kind === "correction" && (note !== (row.note ?? null) || !row.requestReason));
}

type Summary = {
  since: string;
  rows: Array<{ kind: string; label: string; units: number; value: string | null }>;
};

type Props = {
  /** `?heldAdjustment=` from a notification — that one is highlighted. */
  focusId?: string | null;
  onChanged: (message: string) => void;
  onError: (message: string) => void;
  /** This month's write-offs line; the Inventory page shows it in its header instead. */
  showMonthSummary?: boolean;
};

/**
 * Write-offs waiting for approval at this branch, with Approve, Correct and Reject for those who
 * may write off stock, and this month's write-offs by what happened underneath. Posting is
 * counter work: the web posts only where the branch still works without PharmaCeylon POS
 * (`not_live`); live, fallback and not-yet-known branches get the counter handoff instead.
 */
export function WriteOffPanel({ focusId, onChanged, onError, showMonthSummary = true }: Props) {
  const { branchId, user } = useAuth();
  const access = useInventoryAccess();
  const { canSelfApprove } = usePermissions();
  const approvalIds = useRef(new Map<string, string>());
  const [held, setHeld] = useState<HeldWriteOff[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState<HeldWriteOff | null>(null);
  const [reason, setReason] = useState("");
  const [correcting, setCorrecting] = useState<HeldWriteOff | null>(null);
  const [draft, setDraft] = useState<Correction | null>(null);
  const { rollout } = useBranchRollout();
  const counterOnly = rollout?.state !== "not_live";

  const load = useCallback(() => {
    if (!branchId) return;
    apiJson<HeldWriteOff[]>("/inventory/held-adjustments")
      .then((rows) => {
        setHeld(rows);
        // An open correction follows the current preview, so a retry after a 409 is pinned to
        // what the server has now; if the write-off was decided meanwhile, the dialog closes.
        setCorrecting((open) => (open ? rows.find((row) => row.id === open.id) ?? null : null));
      })
      .catch(() => setHeld([]));
    apiJson<Summary>("/inventory/write-offs/summary")
      .then(setSummary)
      .catch(() => setSummary(null));
  }, [branchId]);
  useEffect(load, [load]);

  async function decide(row: HeldWriteOff, action: "accept" | "reject" | "post") {
    setBusy(true);
    try {
      const key = `${row.id}:${row.approvalReview.expectedDigest}:${row.executionApprovalId ?? ""}`;
      if (action === "accept" && !approvalIds.current.has(key)) approvalIds.current.set(key, crypto.randomUUID());
      await apiJson(`/inventory/held-adjustments/${row.id}/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "reject" ? { reason } : action === "accept"
          ? { approvalId: approvalIds.current.get(key), ...row.approvalReview } : { approvalId: row.executionApprovalId }),
      });
      approvalIds.current.delete(key);
      setRejecting(null);
      setReason("");
      load();
      onChanged(
        action === "accept"
          ? "Write-off approved. Stock changes only when posted."
          : action === "post" ? `Wrote off ${row.qty} × ${row.product.name}.`
          : `Write-off rejected; ${row.requester.fullName} has been told why.`,
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : "Couldn't decide the write-off");
    } finally {
      setBusy(false);
    }
  }

  function openCorrection(row: HeldWriteOff) {
    setCorrecting(row);
    setDraft({
      qty: String(row.qty),
      kind: (WRITE_OFF_KINDS.some((k) => k.value === row.kind) ? row.kind : "correction") as WriteOffKind,
      fromQuarantine: row.fromQuarantine === true,
      note: row.note ?? "",
    });
  }

  function closeCorrection() {
    if (busy) return;
    setCorrecting(null);
    setDraft(null);
  }

  const qtyValid = draft != null && /^\d+$/.test(draft.qty.trim()) && Number(draft.qty) >= 1;
  const correctionValid = draft != null && qtyValid && (draft.kind !== "correction" || draft.note.trim().length > 0
    || Boolean(correcting?.requestReason));

  async function saveCorrection() {
    if (!correcting || !draft || !correctionValid) return;
    setBusy(true);
    try {
      const saved = await apiJson<HeldWriteOff & { needsFreshApproval: boolean }>(
        `/inventory/held-adjustments/${correcting.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...correcting.approvalReview,
            qty: Number(draft.qty),
            kind: draft.kind,
            fromQuarantine: draft.fromQuarantine,
            note: draft.note,
          }),
        },
      );
      setCorrecting(null);
      setDraft(null);
      load();
      onChanged(
        saved.needsFreshApproval
          ? correcting.status === "approved"
            ? "Write-off corrected. Its approval was withdrawn; approve it again before it can be posted."
            : "Write-off corrected. Approve it when it's right; stock changes only when posted."
          : "Note saved. The write-off's approval is unchanged.",
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : "Couldn't correct the write-off");
      load();
    } finally {
      setBusy(false);
    }
  }

  const writtenOff = showMonthSummary ? (summary?.rows ?? []) : [];
  if (held.length === 0 && writtenOff.length === 0) return null;

  return (
    <section className={css.writeOffPanel} aria-label="Write-offs">
      {held.length > 0 ? (
        <>
          <h3 className={css.adjStepTitle}>
            {held.length} write-off{held.length === 1 ? "" : "s"} awaiting approval or posting
          </h3>
          <ul className={css.writeOffList}>
            {held.map((row) => (
              <li
                key={row.id}
                className={`${css.writeOffRow}${focusId === row.id ? ` ${css.writeOffFocus}` : ""}`}
              >
                <div className={css.writeOffMain}>
                  <strong>
                    {row.product.name} · {row.qty} unit{row.qty === 1 ? "" : "s"}
                  </strong>
                  <span className={css.fieldHint}>
                    {row.status === "approved" ? "Approved, awaiting posting · "
                      : row.lastApproval?.state === "changed" ? "Corrected, awaiting fresh approval · " : "Awaiting approval · "}{row.kindLabel} · batch {row.batch.batchNo} · {row.requester.fullName}
                    {row.value != null ? ` · ${formatMoney(Number(row.value))}` : ""}
                    {row.requestReason ? ` · ${row.requestReason}` : ""}
                    {row.note && row.note !== row.requestReason ? ` · Note: ${row.note}` : ""}
                    {row.fromQuarantine ? " · From quarantine only" : ""}
                  </span>
                </div>
                {access.canWriteOff ? <div className={css.writeOffActions}>
                  <ModalButton variant="danger" onClick={() => setRejecting(row)} disabled={busy}>Reject</ModalButton>
                  {row.requester.id !== user?.id || canSelfApprove ? (
                    <>
                      <ModalButton onClick={() => openCorrection(row)} disabled={busy}>Correct</ModalButton>
                      <ModalButton onClick={() => void decide(row, "accept")} loading={busy}>
                        {row.status === "approved" ? "Review approval" : "Approve write-off"}
                      </ModalButton>
                    </>
                  ) : <span className={css.fieldHint}>Waiting for someone else to approve it</span>}
                  {row.status === "approved" && row.executionApprovalId && !counterOnly ? <ModalButton variant="primary" onClick={() => void decide(row, "post")} loading={busy}>
                    Post write-off
                  </ModalButton> : null}
                </div> : null}
                <NeedsFreshApproval lastApproval={row.lastApproval} className={css.writeOffHandoff} />
                {row.status === "approved" && row.executionApprovalId && counterOnly ? (
                  <CounterHandoff className={css.writeOffHandoff} branchName="this branch" action="Post the write-off"
                    whoCan={["Inventory clerk", "Pharmacist", "Manager"]} />
                ) : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {writtenOff.length > 0 ? (
        <p className={css.writeOffSummary}>
          <span className={css.fieldHint}>Written off this month:</span>{" "}
          {writtenOff
            .map(
              (row) =>
                `${row.label} ${row.units} unit${row.units === 1 ? "" : "s"}${row.value != null ? ` (${formatMoney(Number(row.value))})` : ""}`,
            )
            .join(" · ")}
        </p>
      ) : null}

      <ConfirmDialog
        open={correcting !== null && draft !== null}
        title="Correct this write-off"
        confirmLabel={correcting && draft && correctionIsMaterial(correcting, draft) ? "Save correction" : "Save note"}
        cancelLabel="Cancel"
        loading={busy}
        confirmDisabled={!correctionValid}
        onCancel={closeCorrection}
        onConfirm={() => void saveCorrection()}
      >
        {correcting && draft ? (
          <div className={css.writeOffCorrection}>
            <p>
              {correcting.product.name} · batch {correcting.batch.batchNo} · entered by {correcting.requester.fullName}.
              Nothing is written off until it&apos;s approved and posted.
            </p>
            <label className={css.field}>
              <span className={css.fieldLabel}>Units to write off</span>
              <input
                className={css.formControl}
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                aria-label="Units to write off"
                value={draft.qty}
                onChange={(e) => setDraft({ ...draft, qty: e.target.value })}
              />
            </label>
            <label className={css.field}>
              <span className={css.fieldLabel}>What happened</span>
              <select
                className={css.formControl}
                aria-label="What happened"
                value={draft.kind}
                onChange={(e) => setDraft({ ...draft, kind: e.target.value as WriteOffKind })}
              >
                {WRITE_OFF_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
              </select>
            </label>
            <label className={css.checkboxRow}>
              <input
                type="checkbox"
                checked={draft.fromQuarantine}
                onChange={(e) => setDraft({ ...draft, fromQuarantine: e.target.checked })}
              />
              <span>Write off from quarantined units only</span>
            </label>
            <label className={css.field}>
              <span className={css.fieldLabel}>Note{draft.kind === "correction" && !correcting.requestReason ? " (required for a correction)" : ""}</span>
              <textarea
                className={css.textarea}
                aria-label="Note"
                value={draft.note}
                onChange={(e) => setDraft({ ...draft, note: e.target.value })}
                maxLength={512}
              />
            </label>
            <p className={css.fieldHint} role="status">
              {correctionIsMaterial(correcting, draft)
                ? correcting.status === "approved"
                  ? "This changes what is written off, so its approval is withdrawn and it needs approving again."
                  : "This changes what is written off; approve it afterwards."
                : "A note alone doesn't change the approval."}
            </p>
          </div>
        ) : null}
      </ConfirmDialog>

      <ConfirmDialog
        open={rejecting !== null}
        title="Reject this write-off?"
        confirmLabel="Reject"
        cancelLabel="Keep it waiting"
        variant="danger"
        loading={busy}
        confirmDisabled={!reason.trim()}
        onCancel={() => {
          if (busy) return;
          setRejecting(null);
          setReason("");
        }}
        onConfirm={() => rejecting && void decide(rejecting, "reject")}
      >
        <p>Nothing is written off. The person who entered it is told why.</p>
        <textarea
          className={css.textarea}
          aria-label="Reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={512}
          placeholder="e.g. Found the units on the back shelf"
        />
      </ConfirmDialog>
    </section>
  );
}
