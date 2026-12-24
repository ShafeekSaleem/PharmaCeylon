import { useEffect, useRef, useState, type RefObject } from "react";
import { DISPLAY_LOCALE } from "@pharmaceylon/shared";
import type { CounterLoyalty, CustomerView, PointsCode } from "../../shared/ipc-contract";
import d from "./Dispensing.module.css";
import { Icon } from "./Icon";
import { invoke } from "./invoke";
import { KeyHint } from "./KeyHint";
import { inField, useKeyBinding } from "./keymap";
import l from "./Loyalty.module.css";
import {
  joinOffer,
  memberFacts,
  pointsFromInput,
  pointsPresets,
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

/** Beside a name in search results: their tier, or that they aren't a member. */
export function RewardsTag({ rewards }: { rewards: CustomerView["rewards"] }) {
  if (!rewards) return null;
  if (rewards.tier) return <TierBadge name={rewards.tier.name} rank={rewards.tier.rank} />;
  return <span className={l.notMember}>{rewards.member ? "Member" : "Not a member"}</span>;
}

/**
 * Under the customer's name: a member's points and perks side by side, or a way to sign them up.
 * Nothing when the programme is off.
 */
export function MemberStrip({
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
  if (error)
    return (
      <div className={l.strip}>
        <span className={l.memberErr}>Rewards: {error}</span>
      </div>
    );
  if (!loyalty || !loyalty.programEnabled) return null;
  const member = loyalty.member;
  if (!member || member.status !== "active")
    return (
      <div className={l.strip}>
        <span>{member ? "Left rewards" : "Not a rewards member"}</span>
        <button
          type="button"
          className={cx(ui.btn, ui.outline, ui.sm)}
          onClick={onEnrol}
          disabled={!canEnrol}
        >
          <Icon name="gift" />
          {member ? "Rejoin rewards" : "Join rewards"}
          <KeyHint keys="F3" small />
        </button>
      </div>
    );
  return (
    <dl className={l.facts} aria-label="Rewards">
      {memberFacts(member).map((fact) => (
        <div key={fact.title}>
          <dt>{fact.title}</dt>
          <dd className={fact.warn ? l.factWarn : undefined}>{fact.detail}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The points row above the ways to pay: use points, why they can't be used, or what they paid. */
export function PointsRow({
  payment,
  offer,
  canUse,
  onOpen,
}: {
  payment: PointsPayment | null;
  offer: PointsOffer;
  canUse: boolean;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      className={cx(l.pointsRow, payment && l.pointsOn, !payment && !offer.on && l.pointsOff)}
      onClick={onOpen}
      disabled={!canUse}
    >
      <Icon name={payment ? "check-circle" : "gift"} />
      <span>
        <b>{payment ? `${pointsText(payment.points)} used` : "Use points"}</b>
        <small>
          {payment
            ? "Code checked"
            : offer.on
              ? `Up to ${pointsText(offer.max)}, Rs ${money(offer.max * offer.pointValueMinor)} off this bill`
              : offer.reason}
        </small>
      </span>
      {payment && <span className={l.pointsEdit}>Edit</span>}
      {(payment || offer.on) && <KeyHint keys="F4" small />}
    </button>
  );
}

/** The sheets' heading: what it is for, and who. */
function SheetHead({ id, title, sub, onClose }: { id: string; title: string; sub: string; onClose: () => void }) {
  return (
    <div className={cx(d.head, l.head)}>
      <span className={cx(ui.kind, d.kind, l.kind)}>
        <Icon name="gift" />
      </span>
      <div>
        <h2 id={id}>{title}</h2>
        <p>{sub}</p>
      </div>
      <span className={ui.grow} />
      <button type="button" className={cx(ui.btn, ui.ghost, d.close)} onClick={onClose} aria-label="Close">
        <Icon name="x" />
      </button>
    </div>
  );
}

/**
 * Signing the customer up at the counter (F3): the cashier reads the wording to them and ticks
 * that they agreed. The server stores the wording with who took it and this branch.
 */
export function EnrolSheet({
  customerName,
  customerPhone,
  loyalty,
  customerId,
  onDone,
  onClose,
}: {
  customerName: string;
  customerPhone: string | null;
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
  const offer = joinOffer(loyalty.program);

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
        <SheetHead
          id="enrol-sheet-title"
          title="Join rewards"
          sub={[customerName, customerPhone].filter(Boolean).join(" · ")}
          onClose={onClose}
        />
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
          <label className={cx(l.agree, agreed && l.agreed)}>
            <input
              ref={tickRef}
              type="checkbox"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
              disabled={!loyalty.hasMobile}
            />
            The customer heard this and agreed
          </label>
          {offer.length > 0 && (
            <div className={l.getBox}>
              <b>What they get</b>
              {offer.map((line) => (
                <span key={line}>{line}</span>
              ))}
            </div>
          )}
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
            {busy ? "Joining…" : "Join rewards"}
            <KeyHint keys="Enter" small onPrimary />
          </button>
        </div>
      </aside>
    </>
  );
}

/**
 * One box per digit, over a single real field, so typing, pasting and the keyboard work as in any
 * other. The boxes are drawn only when the server says how long its codes are.
 */
function CodeInput({
  length,
  value,
  onChange,
  inputRef,
}: {
  length: number | undefined;
  value: string;
  onChange: (digits: string) => void;
  inputRef: RefObject<HTMLInputElement>;
}) {
  const field = (
    <input
      ref={inputRef}
      className={length ? l.boxesIn : cx(ui.in, l.codeIn)}
      inputMode="numeric"
      autoComplete="one-time-code"
      aria-label="Code the customer reads out"
      placeholder={length ? undefined : "Code from their text"}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, length ?? 8))}
    />
  );
  if (!length) return field;
  return (
    <div className={l.boxes}>
      {Array.from({ length }, (_, i) => (
        <span key={i} className={cx(i === Math.min(value.length, length - 1) && l.boxNow)} aria-hidden="true">
          {value[i] ?? ""}
        </span>
      ))}
      {field}
    </div>
  );
}

/**
 * Paying part of the bill with points (F4). The cashier enters the points, the member gets a code
 * by text and reads it back, and the points go on the bill as soon as it is right. A checked code
 * stays good for this sale for a while, so the points can be lowered without a new text.
 */
export function PointsSheet({
  customerId,
  customerName,
  tierName,
  balance,
  billMinor,
  offer,
  codeLength,
  codeMinutes,
  current,
  onApply,
  onClose,
}: {
  customerId: string;
  customerName: string;
  tierName: string | null;
  balance: number;
  /** The bill before points, in cents. */
  billMinor: number;
  offer: Extract<PointsOffer, { on: true }>;
  /** From the programme's settings; unknown to an older server. */
  codeLength?: number;
  codeMinutes?: number;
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
  /** Closed while an answer was on its way: that answer must not touch the bill. */
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
    };
  }, []);

  const points = pointsFromInput(value);
  const inRange = points !== null && points >= offer.min && points <= offer.max;
  // A checked code covers up to the points it was sent for; more needs a new one.
  const covered = code?.verified === true && points !== null && points <= code.points;
  const amountMinor = points === null ? 0 : points * offer.pointValueMinor;
  const codeReady = codeLength ? digits.length === codeLength : digits.length >= 3;
  const presets = pointsPresets(offer);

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
    if (closed.current) return;
    setBusy(false);
    if (result.ok) {
      setCode(result.value);
      setDigits("");
    } else setError(result.error.message);
  }

  async function check() {
    if (!code || busy || !codeReady) return;
    setBusy(true);
    setError(null);
    const result = await invoke(() =>
      window.pos.verifyPointsCode({ customerId, codeId: code.codeId, code: digits }),
    );
    if (closed.current) return;
    setBusy(false);
    setDigits("");
    if (result.ok) {
      const checked = result.value;
      // Right first time: the points go straight on the bill.
      if (checked.verified && inRange && points! <= checked.points)
        onApply({ code: checked, points: points!, amountMinor });
      else setCode(checked);
      return;
    }
    setError(result.error.message);
    // A locked or expired code can't be checked again: start over with a new one.
    if (["LOYALTY_CODE_LOCKED", "LOYALTY_CODE_EXPIRED", "LOYALTY_CODE_USED"].includes(result.error.code))
      setCode(null);
    else codeRef.current?.focus();
  }

  function apply() {
    if (!inRange || !covered || !code) return;
    onApply({ code, points: points!, amountMinor });
  }

  // The code we texted covers up to the points it was sent for: more than that needs a new one.
  const overCode = code !== null && inRange && points! > code.points;
  const step: "amount" | "code" | "ready" = covered ? "ready" : code && !code.verified && !overCode ? "code" : "amount";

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
      // Always what the button at the foot says.
      if (step === "ready") apply();
      else if (step === "amount") void send();
      else if (codeReady) void check();
      else codeRef.current?.focus();
    },
    { inFields: true },
  );

  return (
    <>
      <div className={d.scrim} onClick={onClose} aria-hidden="true" />
      <aside className={cx(d.sheet, l.sheet)} role="dialog" aria-modal="true" aria-labelledby="points-sheet-title">
        <SheetHead
          id="points-sheet-title"
          title="Use points"
          sub={[customerName, tierName, pointsText(balance)].filter(Boolean).join(" · ")}
          onClose={onClose}
        />
        <div className={cx(d.body, l.steps)}>
          <section>
            <i aria-hidden="true">1</i>
            <div>
              <label className={l.stepTitle} htmlFor="points-amount">
                How many points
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
              {presets.length > 1 && (
                <div className={l.presets} role="group" aria-label="Points">
                  {presets.map((n, i) => (
                    <button
                      key={n}
                      type="button"
                      aria-pressed={points === n}
                      onClick={() => {
                        setValue(String(n));
                        pointsRef.current?.focus();
                      }}
                    >
                      {i === presets.length - 1 ? `Most, ${n.toLocaleString(DISPLAY_LOCALE)}` : n.toLocaleString(DISPLAY_LOCALE)}
                    </button>
                  ))}
                </div>
              )}
              {value && !inRange ? (
                <p role="alert" className={ui.badText}>
                  Enter {pointsText(offer.min)} to {pointsText(offer.max)}.
                </p>
              ) : (
                <p className={l.stepNote}>
                  {offer.min.toLocaleString(DISPLAY_LOCALE)} to {pointsText(offer.max)} on this bill. They have{" "}
                  {balance.toLocaleString(DISPLAY_LOCALE)}.
                </p>
              )}
            </div>
          </section>

          <section className={cx(!code && l.stepLater)}>
            <i aria-hidden="true">2</i>
            <div>
              <div className={l.stepTitle}>{code ? "Ask for the code we texted" : "Text them a code"}</div>
              {!code ? (
                <p className={l.stepNote}>
                  They read it back to you. Points are taken only when the sale completes.
                </p>
              ) : code.verified ? (
                <p className={cx(ui.okText, l.checked)}>
                  <Icon name="check-circle" />
                  {covered || points === null || points <= code.points
                    ? `Code checked, for up to ${pointsText(code.points)}.`
                    : `Checked for ${pointsText(code.points)}. Text a new code to use more.`}
                </p>
              ) : (
                <>
                  <CodeInput length={codeLength} value={digits} onChange={setDigits} inputRef={codeRef} />
                  <p className={cx(l.stepNote, l.sentTo)}>
                    <span>
                      Sent to {code.sentTo}.{codeMinutes ? ` Works for ${codeMinutes} minutes.` : ""}
                    </span>
                    <button type="button" onClick={() => void send()} disabled={!inRange || busy}>
                      Send again
                    </button>
                  </p>
                </>
              )}
            </div>
          </section>

          {error && (
            <div role="alert" className={cx(ui.note, ui.noteBad)}>
              <Icon name="alert-triangle" />
              <span>{error}</span>
            </div>
          )}

          <dl className={l.sum}>
            <dt>Bill</dt>
            <dd>Rs {money(billMinor)}</dd>
            <dt>Points</dt>
            <dd className={l.sumOff}>− Rs {money(inRange ? amountMinor : 0)}</dd>
            <dt>Left to pay</dt>
            <dd>Rs {money(Math.max(0, billMinor - (inRange ? amountMinor : 0)))}</dd>
          </dl>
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
              Use {pointsText(points ?? 0)}
              <KeyHint keys="Enter" small onPrimary />
            </button>
          ) : step === "code" ? (
            <button
              type="button"
              className={cx(ui.btn, ui.primary, ui.lg)}
              onClick={() => void check()}
              disabled={busy || !codeReady}
            >
              <Icon name="check-circle" />
              {busy ? "Checking…" : "Check code"}
              <KeyHint keys="Enter" small onPrimary />
            </button>
          ) : (
            <button
              type="button"
              className={cx(ui.btn, ui.primary, ui.lg)}
              onClick={() => void send()}
              disabled={!inRange || busy}
            >
              <Icon name="smartphone" />
              {busy ? "Sending…" : code ? "Text a new code" : "Text the code"}
              <KeyHint keys="Enter" small onPrimary />
            </button>
          )}
        </div>
      </aside>
    </>
  );
}
