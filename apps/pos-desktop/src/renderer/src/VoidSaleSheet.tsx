import { useEffect, useRef, useState } from "react";
import type { ApproverView, CompletedSale } from "../../shared/ipc-contract";
import d from "./Dispensing.module.css";
import { shortDay, time } from "./format";
import { Icon } from "./Icon";
import { invoke } from "./invoke";
import { KeyHint } from "./KeyHint";
import { KeyScope, useKeyBinding } from "./keymap";
import { METHOD_LABELS } from "./returns-model";
import { voidEffects } from "./sales-model";
import { minor, money } from "./sell-model";
import { Avatar } from "./Shell";
import ui from "./ui.module.css";
import { cx } from "./useAction";
import v from "./VoidSaleSheet.module.css";

const REASONS = ["Rung up by mistake", "Same sale rung up twice", "Customer left before paying"];
const OTHER = "Something else";

type Props = {
  sale: CompletedSale;
  customerName: string | null;
  onClose: () => void;
  /** The sale is voided; the message says what to hand back. */
  onVoided: (message: string) => void;
  /** Sent, but the server never answered: it waits in Counter work to be confirmed. */
  onUncertain: (message: string) => void;
};

/**
 * Void sale (SH1 #530, board ShPosVoid): for a sale rung up by mistake in the shift still open
 * here. The cashier says why, sees what goes back, reverses a card or wallet payment first, and a
 * manager approves with their own PIN. The server decides every part of it again.
 */
export function VoidSaleSheet(props: Props) {
  // Its own layer, so the Sales page's keys are quiet while it's open.
  return (
    <KeyScope layer>
      <Dialog {...props} />
    </KeyScope>
  );
}

function Dialog({ sale, customerName, onClose, onVoided, onUncertain }: Props) {
  const [reason, setReason] = useState<string>(REASONS[0]!);
  const [other, setOther] = useState("");
  const [reversed, setReversed] = useState(false);
  const [approvers, setApprovers] = useState<ApproverView[] | null>(null);
  const [approverId, setApproverId] = useState<string | null>(null);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const firstReason = useRef<HTMLInputElement>(null);
  const pinRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    firstReason.current?.focus();
    void invoke(() => window.pos.listVoidApprovers()).then((result) => {
      if (!result.ok) {
        setApprovers([]);
        setError(result.error.message);
        return;
      }
      setApprovers(result.value);
      // One manager here: there is nothing to pick.
      if (result.value.length === 1) setApproverId(result.value[0]!.userId);
    });
  }, []);

  const { elsewhere, cashMinor } = voidEffects(sale);
  const approver = approvers?.find((a) => a.userId === approverId) ?? null;
  const why = (reason === OTHER ? other : reason).trim();
  const ready = !busy && why.length >= 3 && (elsewhere.length === 0 || reversed) && approver !== null && pin.length >= 4;

  async function submit() {
    if (!ready || !approver) return;
    setBusy(true);
    setError(null);
    const result = await invoke(() =>
      window.pos.voidSale({
        saleId: sale.saleId,
        reason: why,
        reversalConfirmed: elsewhere.length > 0 && reversed,
        coSign: { approverUserId: approver.userId, pin },
      }),
    );
    setBusy(false);
    setPin("");
    if (result.ok) {
      const cash = result.value.paidBack.find((part) => part.method === "cash");
      onVoided(
        `Sale voided, approved by ${result.value.approverName}.${cash ? ` Give back Rs ${money(cash.amountMinor)} in cash.` : ""}`,
      );
      return;
    }
    if (result.error.code === "COMMAND_UNCERTAIN") {
      onUncertain("The server didn't answer, so this void may or may not have gone through. Confirm it in Counter work.");
      return;
    }
    setError(result.error.message);
    pinRef.current?.focus();
  }

  useKeyBinding("Escape", onClose, { enabled: !busy });
  useKeyBinding("F12", () => void submit(), { enabled: ready });

  const lines = sale.lines.map((line) => `${line.name} ×${line.qty}`).join(", ");

  return (
    <div className={v.backdrop}>
      <div className={d.scrim} onClick={busy ? undefined : onClose} aria-hidden="true" />
      <section className={v.dialog} role="dialog" aria-modal="true" aria-labelledby="void-sale-title">
        <div className={v.head}>
          <div>
            <h2 id="void-sale-title">Void {sale.invoiceNo}?</h2>
            <p>
              Rs {money(minor(sale.grandTotal))} · {shortDay(new Date(sale.soldAt))} {time(new Date(sale.soldAt))} · this
              shift
            </p>
          </div>
          <button type="button" className={cx(ui.btn, ui.ghost)} onClick={onClose} disabled={busy} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>

        <fieldset className={v.why}>
          <legend>Why?</legend>
          <div className={v.reasons}>
            {[...REASONS, OTHER].map((option, i) => (
              <label key={option} className={cx(v.reason, reason === option && v.reasonOn)}>
                <input
                  ref={i === 0 ? firstReason : undefined}
                  type="radio"
                  name="void-reason"
                  checked={reason === option}
                  onChange={() => setReason(option)}
                />
                {option}
              </label>
            ))}
          </div>
          {reason === OTHER && (
            <input
              className={ui.in}
              value={other}
              onChange={(e) => setOther(e.target.value)}
              maxLength={500}
              placeholder="Say what happened"
              aria-label="Say what happened"
              autoFocus
            />
          )}
        </fieldset>

        <ul className={v.effects} aria-label="What happens">
          <li>
            <Icon name="package" />
            <span>
              {sale.lines.length} line{sale.lines.length === 1 ? " goes" : "s go"} back to the shelf ({lines})
            </span>
          </li>
          {cashMinor > 0 && (
            <li>
              <Icon name="banknote" />
              <span>
                <b>Cash Rs {money(cashMinor)}:</b> give it back from the drawer
              </span>
            </li>
          )}
          {elsewhere.map((part) => (
            <li key={part.method} className={v.warn}>
              <Icon name={part.method === "card" ? "credit-card" : "smartphone"} />
              <span>
                <b>
                  {METHOD_LABELS[part.method] ?? part.method} Rs {money(part.amountMinor)}:
                </b>{" "}
                {part.method === "card"
                  ? "reverse it on the card terminal first, then confirm here"
                  : "reverse it in the wallet app first, then confirm here"}
              </span>
            </li>
          ))}
          {elsewhere.length > 0 && (
            <li>
              <label className={v.confirm}>
                <input type="checkbox" checked={reversed} onChange={(e) => setReversed(e.target.checked)} />I have
                reversed the payment
              </label>
            </li>
          )}
          {customerName && (
            <li>
              <Icon name="user" />
              <span>Any loyalty points {customerName} earned or used on this sale are put back</span>
            </li>
          )}
        </ul>

        <div className={d.list} role="group" aria-label="Manager approval">
          {approvers === null && <p className={ui.muted}>Looking up who can approve…</p>}
          {approvers?.length === 0 && !error && <p className={ui.muted}>Nobody at this branch can approve a void.</p>}
          {approvers?.map((a) => {
            if (a.userId !== approverId)
              return (
                <button
                  key={a.userId}
                  type="button"
                  className={cx(d.pharm, v.approver)}
                  disabled={busy}
                  onClick={() => {
                    setApproverId(a.userId);
                    setPin("");
                    window.setTimeout(() => pinRef.current?.focus(), 0);
                  }}
                >
                  <Avatar id={a.userId} name={a.fullName} className={d.av} />
                  <div>
                    <b>{a.fullName}</b>
                    <small>{a.hasPin ? "Approves with their PIN" : "No PIN yet, approves with their login password"}</small>
                  </div>
                </button>
              );
            return (
              <div key={a.userId} className={cx(d.pharm, v.approver, v.approverOn)}>
                <Avatar id={a.userId} name={a.fullName} className={d.av} />
                <div>
                  <b>{a.fullName}</b>
                  <small>Approves this void</small>
                </div>
                <div className={d.pinMini}>
                  <span>{a.hasPin ? "Manager PIN" : "Their login password"}</span>
                  {a.hasPin ? (
                    <div className={d.dots}>
                      {Array.from({ length: Math.max(6, pin.length) }, (_, i) => (
                        <i key={i} className={i < pin.length ? d.f : undefined} />
                      ))}
                      <input
                        ref={pinRef}
                        type="password"
                        inputMode="numeric"
                        autoComplete="off"
                        aria-label={`${a.fullName}'s PIN`}
                        value={pin}
                        maxLength={8}
                        disabled={busy}
                        onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
                      />
                    </div>
                  ) : (
                    <input
                      ref={pinRef}
                      type="password"
                      autoComplete="off"
                      className={cx(ui.in, d.password)}
                      aria-label={`${a.fullName}'s login password`}
                      value={pin}
                      maxLength={128}
                      disabled={busy}
                      onChange={(e) => setPin(e.target.value)}
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {error && (
          <p role="alert" className={ui.badText}>
            {error}
          </p>
        )}

        <div className={v.foot}>
          <button type="button" className={cx(ui.btn, ui.outline, ui.lg)} onClick={onClose} disabled={busy}>
            Keep the sale <KeyHint keys="Escape" small />
          </button>
          <button type="button" className={cx(ui.btn, ui.lg, v.danger)} onClick={() => void submit()} disabled={!ready}>
            <Icon name="ban" />
            {busy ? "Voiding…" : "Void sale"}
            <KeyHint keys="F12" small onPrimary />
          </button>
        </div>
        <p className={v.kept}>
          The receipt is kept and marked Voided. It shows in Sales history with who voided it and why.
        </p>
      </section>
    </div>
  );
}
