import { useEffect, useRef, useState } from "react";
import type { CounterLoyalty, PointsCode } from "../../shared/ipc-contract";
import d from "./Dispensing.module.css";
import { Icon } from "./Icon";
import { invoke } from "./invoke";
import { KeyHint } from "./KeyHint";
import { inField, useKeyBinding } from "./keymap";
import l from "./Loyalty.module.css";
import {
  perksText,
  pointsFromInput,
  pointsText,
  tierTone,
  type PointsOffer,
  type PointsPayment,
} from "./loyalty-model";
import { money } from "./sell-model";
import ui from "./ui.module.css";
import { cx } from "./useAction";

/** C1 #397: the member's tier as a small coloured badge. */
export function TierBadge({ name, rank }: { name: string; rank: number }) {
  return <span className={cx(l.tier, l[`tier${tierTone(rank)}`])}>{name}</span>;
}

/**
 * The second line of the customer strip for loyalty: the member's tier, points and perks, or a
 * way to sign them up. Nothing for a walk-in, or when the programme is off.
 */
export function MemberLine({
  loyalty,
  error,
  canEnrol,
  onEnrol,
}: {
  loyalty: CounterLoyalty | null;
  error: string | null;
  /** Off while offline or mid-sale; the button stays so the cashier sees the offer. */
  canEnrol: boolean;
  onEnrol: () => void;
}) {
  if (error) return <small className={l.memberErr}>Rewards: {error}</small>;
  if (!loyalty || !loyalty.programEnabled) return null;
  const member = loyalty.member;
  if (!member || member.status !== "active")
    return (
      <span className={l.member}>
        <small>{member ? "Left the rewards programme" : "Not a rewards member"}</small>
        <button
          type="button"
          className={cx(ui.btn, ui.ghost, ui.sm, l.enrolBtn)}
          onClick={onEnrol}
          disabled={!canEnrol}
        >
          <Icon name="gift" />
          {member ? "Rejoin" : "Sign up"}
          <KeyHint keys="F3" small />
        </button>
      </span>
    );
  const perks = perksText(member.perks);
  return (
    <span className={l.member}>
      {member.tier && <TierBadge name={member.tier.name} rank={member.tier.rank} />}
      <b className={l.points}>{pointsText(member.pointsBalance)}</b>
      <small>
        worth Rs {money(Math.round(Number(member.pointsValue) * 100))}
        {member.expiringSoon ? ` · ${pointsText(member.expiringSoon.points)} expire soon` : ""}
        {perks ? ` · ${perks}` : ""}
      </small>
    </span>
  );
}

/**
 * Signing the customer up at the counter (F3): the cashier reads the wording to them and ticks
 * that they agreed. The server stores the wording with who took it and this branch.
 */
export function EnrolSheet({
  customerName,
  loyalty,
  customerId,
  onDone,
  onClose,
}: {
  customerName: string;
  loyalty: CounterLoyalty;
  customerId: string;
  onDone: (loyalty: CounterLoyalty) => void;
  onClose: () => void;
}) {
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tickRef = useRef<HTMLInputElement>(null);
  useEffect(() => tickRef.current?.focus(), []);
  const ready = agreed && loyalty.hasMobile && !busy;

  async function enrol() {
    if (!ready) return;
    setBusy(true);
    setError(null);
    const result = await invoke(() =>
      window.pos.enrolLoyalty({ customerId, consentText: loyalty.consentText }),
    );
    setBusy(false);
    if (result.ok) onDone(result.value);
    else setError(result.error.message);
  }

  useKeyBinding("Escape", () => onClose());
  useKeyBinding(
    ["Enter", "Ctrl+Enter"],
    (event) => {
      if (!ready) return false;
      if (!event.ctrlKey && inField(event.target) && event.target !== tickRef.current) return false;
      void enrol();
    },
    { inFields: true },
  );

  return (
    <>
      <div className={d.scrim} onClick={onClose} aria-hidden="true" />
      <aside className={cx(d.sheet, l.sheet)} role="dialog" aria-modal="true" aria-labelledby="enrol-sheet-title">
        <div className={d.head}>
          <span className={cx(ui.kind, d.kind, l.kind)}>
            <Icon name="gift" />
          </span>
          <div>
            <div className={ui.eyebrow}>Rewards sign-up</div>
            <h2 id="enrol-sheet-title">{customerName}</h2>
          </div>
          <span className={ui.grow} />
          <button type="button" className={cx(ui.btn, ui.ghost, d.close)} onClick={onClose} aria-label="Back to sale">
            <Icon name="x" />
          </button>
        </div>
        <div className={d.body}>
          {!loyalty.hasMobile && (
            <div role="alert" className={cx(ui.note, ui.noteWarn)}>
              <Icon name="smartphone" />
              <span>
                Members are found by their mobile number. Add it to the customer in the back office, then sign
                them up.
              </span>
            </div>
          )}
          <div>
            <div className={d.subH}>Read this to the customer</div>
            <blockquote className={l.consent}>{loyalty.consentText}</blockquote>
          </div>
          <label className={l.agree}>
            <input
              ref={tickRef}
              type="checkbox"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
              disabled={!loyalty.hasMobile}
            />
            The customer heard this and agreed to join
          </label>
          {error && (
            <p role="alert" className={ui.badText}>
              {error}
            </p>
          )}
        </div>
        <div className={d.foot}>
          <span className={ui.grow} />
          <button type="button" className={cx(ui.btn, ui.outline, ui.lg)} onClick={onClose}>
            Back to sale <KeyHint keys="Escape" small />
          </button>
          <button type="button" className={cx(ui.btn, ui.primary, ui.lg)} onClick={() => void enrol()} disabled={!ready}>
            <Icon name="gift" />
            {busy ? "Signing up…" : "Sign up"}
            <KeyHint keys="Enter" small onPrimary />
          </button>
        </div>
      </aside>
    </>
  );
}

/**
 * Paying part of the bill with points (F4). The cashier enters the points, the member gets a code
 * by text and reads it back, and the points go on the bill. A checked code stays good for this
 * sale for a while, so the points can be lowered without a new text.
 */
export function PointsSheet({
  customerId,
  customerName,
  balance,
  offer,
  current,
  onApply,
  onClose,
}: {
  customerId: string;
  customerName: string;
  balance: number;
  offer: Extract<PointsOffer, { on: true }>;
  /** The points already on the bill, with their checked code. */
  current: PointsPayment | null;
  onApply: (payment: PointsPayment | null) => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState(String(current?.points ?? offer.max));
  const [code, setCode] = useState<PointsCode | null>(current?.code ?? null);
  const [digits, setDigits] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pointsRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);

  const points = pointsFromInput(value);
  const inRange = points !== null && points >= offer.min && points <= offer.max;
  // A checked code covers up to the points it was sent for; more needs a new one.
  const covered = code?.verified === true && points !== null && points <= code.points;
  const amountMinor = points === null ? 0 : points * offer.pointValueMinor;

  useEffect(() => {
    if (code && !code.verified) codeRef.current?.focus();
    else {
      pointsRef.current?.focus();
      pointsRef.current?.select();
    }
  }, [code]);

  async function send() {
    if (!inRange || busy) return;
    setBusy(true);
    setError(null);
    const result = await invoke(() => window.pos.requestPointsCode({ customerId, points: points! }));
    setBusy(false);
    if (result.ok) {
      setCode(result.value);
      setDigits("");
    } else setError(result.error.message);
  }

  async function check() {
    if (!code || busy || !/^\d{3,}$/.test(digits.replace(/\s/g, ""))) return;
    setBusy(true);
    setError(null);
    const result = await invoke(() =>
      window.pos.verifyPointsCode({ customerId, codeId: code.codeId, code: digits }),
    );
    setBusy(false);
    setDigits("");
    if (result.ok) setCode(result.value);
    else {
      setError(result.error.message);
      // A locked or expired code can't be checked again: start over with a new one.
      if (["LOYALTY_CODE_LOCKED", "LOYALTY_CODE_EXPIRED", "LOYALTY_CODE_USED"].includes(result.error.code))
        setCode(null);
    }
  }

  function apply() {
    if (!inRange || !covered || !code) return;
    onApply({ code, points: points!, amountMinor });
  }

  const step: "amount" | "code" | "ready" = covered ? "ready" : code && !code.verified ? "code" : "amount";

  useKeyBinding("Escape", () => onClose());
  useKeyBinding("F4", () => {
    (step === "code" ? codeRef.current : pointsRef.current)?.focus();
  });
  useKeyBinding(
    ["Enter", "Ctrl+Enter"],
    (event) => {
      const target = event.target as Element | null;
      if (
        !event.ctrlKey &&
        target !== pointsRef.current &&
        target !== codeRef.current &&
        (inField(target) || target?.closest?.("button, a, [role='button']"))
      )
        return false;
      if (step === "ready") apply();
      else if (step === "code" && target === codeRef.current) void check();
      else if (target === pointsRef.current || step === "amount") void send();
      else return false;
    },
    { inFields: true },
  );

  return (
    <>
      <div className={d.scrim} onClick={onClose} aria-hidden="true" />
      <aside className={cx(d.sheet, l.sheet)} role="dialog" aria-modal="true" aria-labelledby="points-sheet-title">
        <div className={d.head}>
          <span className={cx(ui.kind, d.kind, l.kind)}>
            <Icon name="gift" />
          </span>
          <div>
            <div className={ui.eyebrow}>
              Pay with points · {pointsText(balance)} available
            </div>
            <h2 id="points-sheet-title">{customerName}</h2>
          </div>
          <span className={ui.grow} />
          <button type="button" className={cx(ui.btn, ui.ghost, d.close)} onClick={onClose} aria-label="Back to sale">
            <Icon name="x" />
          </button>
        </div>
        <div className={d.body}>
          <div>
            <label className={d.subH} htmlFor="points-amount">
              Points to spend <span>{pointsText(offer.min)} to {pointsText(offer.max)} on this bill</span>
            </label>
            <div className={cx(l.amount, value && !inRange && l.amountBad)}>
              <input
                ref={pointsRef}
                id="points-amount"
                inputMode="numeric"
                autoComplete="off"
                value={value}
                aria-invalid={Boolean(value) && !inRange}
                onChange={(e) => setValue(e.target.value.replace(/[^\d]/g, ""))}
              />
              <small>pts</small>
              <b>Rs {money(amountMinor)}</b>
            </div>
            {value && !inRange && (
              <p role="alert" className={ui.badText}>
                Enter {pointsText(offer.min)} to {pointsText(offer.max)}.
              </p>
            )}
          </div>

          {code && (
            <div className={l.code}>
              <div className={d.subH}>
                Code sent to {code.sentTo}
                <span>{code.verified ? `checked for up to ${pointsText(code.points)}` : `for ${pointsText(code.points)}`}</span>
              </div>
              {code.verified ? (
                <p className={cx(ui.okText, l.checked)}>
                  <Icon name="check-circle" />
                  The customer read the code back.
                  {!covered && points !== null && points > code.points ? " Send a new code to spend more." : ""}
                </p>
              ) : (
                <div className={l.codeRow}>
                  <input
                    ref={codeRef}
                    className={cx(ui.in, l.codeIn)}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    aria-label="Code the customer reads out"
                    placeholder="Code from their text"
                    value={digits}
                    onChange={(e) => setDigits(e.target.value.replace(/[^\d\s]/g, ""))}
                  />
                  <button
                    type="button"
                    className={cx(ui.btn, ui.outline, ui.lg)}
                    onClick={() => void check()}
                    disabled={busy || digits.replace(/\s/g, "").length < 3}
                  >
                    Check code
                  </button>
                </div>
              )}
            </div>
          )}

          {error && (
            <div role="alert" className={cx(ui.note, ui.noteBad)}>
              <Icon name="alert-triangle" />
              <span>{error}</span>
            </div>
          )}
          {step === "amount" && !code && (
            <p className={ui.muted}>
              The customer gets a code by text and reads it back to you. Points are taken only when the sale
              completes.
            </p>
          )}
        </div>
        <div className={d.foot}>
          {current && (
            <button type="button" className={cx(ui.btn, ui.ghost, ui.lg)} onClick={() => onApply(null)}>
              <Icon name="trash" />
              Take points off
            </button>
          )}
          <span className={ui.grow} />
          <button type="button" className={cx(ui.btn, ui.outline, ui.lg)} onClick={onClose}>
            Back to sale <KeyHint keys="Escape" small />
          </button>
          {step === "ready" ? (
            <button type="button" className={cx(ui.btn, ui.primary, ui.lg)} onClick={apply} disabled={!inRange}>
              <Icon name="check-circle" />
              Use Rs {money(amountMinor)}
              <KeyHint keys="Enter" small onPrimary />
            </button>
          ) : (
            <button
              type="button"
              className={cx(ui.btn, step === "code" ? ui.outline : ui.primary, ui.lg)}
              onClick={() => void send()}
              disabled={!inRange || busy}
            >
              <Icon name="smartphone" />
              {busy && step === "amount" ? "Sending…" : code ? "Send a new code" : "Text the code"}
              {step === "amount" && <KeyHint keys="Enter" small onPrimary />}
            </button>
          )}
        </div>
      </aside>
    </>
  );
}
