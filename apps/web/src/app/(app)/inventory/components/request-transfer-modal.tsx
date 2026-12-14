"use client";

import { DISPLAY_LOCALE, STOCK_REQUEST_MAX_QTY, STOCK_REQUEST_TEXT_MAX, type StockRequestView } from "@pharmaceylon/shared";
import { useEffect, useMemo, useState } from "react";
import { Alert } from "@/components/alert";
import { DatePicker, Modal, ModalButton, ModalFooter } from "@/components/ui";
import { apiJson } from "@/lib/auth-client";
import css from "../../purchasing/purchasing.module.css";
import tcss from "./request-transfer-modal.module.css";
import type { StockRow } from "../types";

type Props = {
  row: (Pick<StockRow,"productId"|"otherBranches"|"reorderGap"> & {product: Pick<StockRow["product"],"name"|"reorderLevel">}) | null;
  review?: {branchId:string; receiver:string; limit:number; pack:number; protectedUnits:number; shortage:number; revalidate:(qty:number)=>Promise<void>};
  onClose: () => void;
  onRequested: (request: StockRequestView) => void;
};

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * How many to ask for by default: enough to reach the reorder level, never more than the branch
 * asked holds, and at least one.
 */
export function suggestedRequestQty(row: Pick<StockRow, "reorderGap">, branchAvailable: number): number {
  const want = Math.max(1, row.reorderGap || 1);
  return Math.max(1, Math.min(want, branchAvailable || want));
}

/**
 * "Request transfer" (UI1 #205 Phase 4): ask another branch for this product. The branch asked
 * picks the batches and sends it as a normal transfer, or declines with a reason.
 */
export function RequestTransferModal({ row, onClose, onRequested, review }: Props) {
  const branches = useMemo(() => (row?.otherBranches ?? []).filter((b) => b.available > 0), [row]);
  const [fromBranchId, setFromBranchId] = useState("");
  const [qty, setQty] = useState("1");
  const [neededBy, setNeededBy] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!row) return;
    const first = branches[0];
    setFromBranchId(first?.branchId ?? "");
    setQty(String(suggestedRequestQty(row, first?.available ?? 0)));
    setNeededBy("");
    setNote("");
    setError(null);
    setSaving(false);
  }, [row, branches]);

  const chosen = branches.find((b) => b.branchId === fromBranchId) ?? null;
  const n = Number(qty);
  const qtyError =
    !Number.isInteger(n) || n < 1
      ? "Enter a whole number of units"
      : n > STOCK_REQUEST_MAX_QTY
        ? "That's more than one request can ask for"
        : review && (n > review.limit || n % review.pack !== 0)
          ? `Use multiples of ${review.pack}, up to ${review.limit} units.`
          : null;
  const moreThanTheyHave = chosen && !qtyError && n > chosen.available;

  async function submit() {
    if (!row || !chosen || qtyError || saving) return;
    setSaving(true);
    setError(null);
    try {
      await review?.revalidate(n);
      const made = await apiJson<StockRequestView>("/stock-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(review ? {"x-branch-id":review.branchId} : {}) },
        body: JSON.stringify({
          fromBranchId: chosen.branchId,
          productId: row.productId,
          qty: n,
          neededBy: neededBy || null,
          note: note.trim() || null,
        }),
      });
      onRequested(made);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The request didn't go through. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={!!row}
      onClose={onClose}
      title={review ? "Request transfer to "+review.receiver : "Request transfer"}
      description={
        row
          ? `Ask another branch to send ${row.product.name}. They pick the batches and send it, or tell you why not.`
          : undefined
      }
      size="md"
      canDismiss={!saving}
      footer={
        <ModalFooter>
          <ModalButton variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </ModalButton>
          <ModalButton
            variant="primary"
            onClick={() => void submit()}
            loading={saving}
            disabled={saving || !chosen || !!qtyError}
          >
            Send request
          </ModalButton>
        </ModalFooter>
      }
    >
      {error ? (
        <Alert variant="error" className={css.modalAlert}>
          {error}
        </Alert>
      ) : null}
      {row && branches.length === 0 ? (
        <Alert variant="info" className={css.modalAlert}>
          No other branch has {row.product.name} to spare right now. Add it to an order instead.
        </Alert>
      ) : null}

      <fieldset className={tcss.branches}>
        <legend className={css.fieldLabel}>Ask which branch</legend>
        {branches.map((b) => (
          <label key={b.branchId} className={tcss.branchOption}>
            <input
              type="radio"
              name="request-from-branch"
              value={b.branchId}
              checked={fromBranchId === b.branchId}
              onChange={() => setFromBranchId(b.branchId)}
              disabled={saving}
            />
            <span className={tcss.branchName}>{b.name}</span>
            <span className={tcss.branchQty}>{b.available.toLocaleString(DISPLAY_LOCALE)} {review ? "surplus units" : "can sell"}</span>
          </label>
        ))}
      </fieldset>

      <div className={tcss.grid}>
        <div className={css.field}>
          <label className={css.fieldLabel} htmlFor="request-qty">
            Units
          </label>
          <input
            id="request-qty"
            className={`${css.input}${qtyError ? ` ${css.inputError}` : ""}`}
            inputMode="numeric"
            value={qty}
            onChange={(e) => setQty(e.target.value.replace(/[^\d]/g, ""))}
            disabled={saving}
            aria-invalid={!!qtyError}
            aria-describedby="request-qty-hint"
          />
          <span id="request-qty-hint" className={tcss.hint} role={qtyError ? "alert" : undefined}>
            {qtyError ??
              (review ? `Keep ${review.protectedUnits} units at the donor branch. Suggested maximum ${review.limit} units. ${review.shortage-review.limit} more needed after the suggested transfer.` : moreThanTheyHave
                ? `${chosen!.name} has ${chosen!.available} to sell; they may send fewer.`
                : `Brings you up to the reorder level of ${row?.product.reorderLevel ?? 0}.`)}
          </span>
        </div>
        <div className={css.field}>
          <label className={css.fieldLabel} htmlFor="request-needed-by">
            Needed by (optional)
          </label>
          <DatePicker
            variant="field"
            id="request-needed-by"
            label="Needed by"
            value={neededBy}
            onChange={setNeededBy}
            min={todayIso()}
            disabled={saving}
            placeholder="Any time"
          />
        </div>
      </div>

      <div className={css.field}>
        <label className={css.fieldLabel} htmlFor="request-note">
          Note for them (optional)
        </label>
        <textarea
          id="request-note"
          className={css.textarea}
          rows={2}
          maxLength={STOCK_REQUEST_TEXT_MAX}
          placeholder="For a waiting prescription, out since Monday…"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          disabled={saving}
        />
      </div>
    </Modal>
  );
}
