import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { ProductStock, StockBatch } from "../../shared/ipc-contract";
import d from "./Dispensing.module.css";
import { Icon } from "./Icon";
import { invoke } from "./invoke";
import { KeyHint } from "./KeyHint";
import { KeyScope, useKeyBinding } from "./keymap";
import { productName } from "./stock-model";
import ui from "./ui.module.css";
import { cx } from "./useAction";

/** A real calendar date, `YYYY-MM-DD`; a placeholder or a typo like 2027-02-30 is not. */
export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/**
 * W5 #67: confirm the expiry date printed on an imported batch that came in with a placeholder.
 * One signed command naming the batch and the date; the batch can be sold once it is confirmed.
 * Online only, like every signed stock change.
 */
export function ConfirmExpirySheet({
  product,
  batch,
  online,
  onClose,
  onDone,
}: {
  product: ProductStock;
  batch: StockBatch;
  online: boolean;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const ready = online && !busy && isCalendarDate(date);

  async function confirm() {
    if (!ready) return;
    setBusy(true);
    setError(null);
    const result = await invoke(() => window.pos.confirmBatchExpiry({ batchId: batch.batchId, expiryDate: date }));
    setBusy(false);
    if (!result.ok) {
      setError(result.error.message);
      return;
    }
    onDone(
      `${result.value.alreadyApplied ? "Already confirmed" : "Confirmed"} expiry ${result.value.expiryDate} for batch ${batch.batchNo}. It can be sold.`,
    );
  }

  useKeyBinding("Escape", onClose, { enabled: !busy });
  useKeyBinding("Ctrl+Enter", () => void confirm(), { enabled: ready, inFields: true });

  return (
    <KeyScope layer>
      <div className={d.scrim} onClick={busy ? undefined : onClose} aria-hidden="true" />
      <aside className={d.sheet} role="dialog" aria-modal="true" aria-labelledby="confirm-expiry-title">
        <div className={d.head}>
          <span className={cx(ui.kind, d.kind)} style={{ "--c": "var(--pos-t-amber)" } as CSSProperties}>
            <Icon name="calendar" />
          </span>
          <div>
            <div className={ui.eyebrow}>Stock · {productName(product.product)}</div>
            <h2 id="confirm-expiry-title">Confirm expiry date</h2>
          </div>
          <button type="button" className={cx(ui.btn, ui.ghost, d.close)} onClick={onClose} aria-label="Close" disabled={busy}>
            <Icon name="x" />
          </button>
        </div>
        <div className={d.body}>
          <p>
            Batch <b className={ui.mono}>{batch.batchNo}</b> was imported without a real expiry date, so it isn&apos;t
            sold. Enter the date printed on the pack.
          </p>
          <div className={ui.f}>
            <label htmlFor="confirm-expiry-date">Expiry date</label>
            <input
              ref={input}
              id="confirm-expiry-date"
              className={ui.in}
              type="date"
              value={date}
              disabled={busy}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          {!online && (
            <p role="status" className={ui.badText}>
              Confirming needs the server. This counter is offline.
            </p>
          )}
          {error && (
            <p role="alert" className={ui.badText}>
              {error}
            </p>
          )}
        </div>
        <div className={d.foot}>
          <span className={ui.grow} />
          <button type="button" className={cx(ui.btn, ui.outline, ui.lg)} onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className={cx(ui.btn, ui.primary, ui.lg)} disabled={!ready} onClick={() => void confirm()}>
            {busy ? "Confirming…" : "Confirm expiry"}
            <KeyHint keys="Ctrl+Enter" onPrimary spaced />
          </button>
        </div>
      </aside>
    </KeyScope>
  );
}
