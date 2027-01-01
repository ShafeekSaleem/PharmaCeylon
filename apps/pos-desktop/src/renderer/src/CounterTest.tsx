import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import type {
  ApiReachability,
  DeviceState,
  Printer,
  ReadinessReport,
} from "../../shared/ipc-contract";
import {
  checkedCount,
  checkStates,
  finishCounterTest,
  NO_ANSWERS,
  offlineFact,
  type CheckAnswers,
  type CheckState,
} from "./counter-test-model";
import styles from "./CounterTest.module.css";
import full from "./Fullscreen.module.css";
import { time } from "./format";
import { Icon } from "./Icon";
import { KeyHint } from "./KeyHint";
import { useKeyBinding } from "./keymap";
import { SetupRail, StepHead } from "./Setup";
import setup from "./Setup.module.css";
import ui from "./ui.module.css";
import { cx } from "./useAction";

/**
 * OB1 D1, the approved "Test this counter" board: step 4 of 5 on a newly enrolled counter, before
 * staff sign in. The receipt printer, the cash drawer, the scanner and its part in offline
 * selling, each a few seconds. Nobody is signed in here, so the printer's answer is kept on this
 * computer and recorded on the server when the person who set the counter up signs in (it ticks
 * the counter's test receipt on the web Get started page); the rest are for the person here. None
 * blocks going on: "Continue" is always there, and the checks stay on This counter.
 */
export function CounterTestScreen({
  state,
  api,
  readiness,
  onDone,
}: {
  state: DeviceState;
  api: ApiReachability | null;
  readiness: ReadinessReport | null;
  onDone: () => void;
}) {
  const enrollment = state.enrollment!;
  const [answers, setAnswers] = useState<CheckAnswers>({
    ...NO_ANSWERS,
    printed: Boolean(enrollment.lastTestReceipt ?? enrollment.heldTestReceipt),
  });
  const set = (patch: Partial<CheckAnswers>) =>
    setAnswers((a) => ({ ...a, ...patch }));
  const offline = offlineFact(state, readiness);
  const states = checkStates(answers, offline.state);
  const checked = checkedCount(states);

  function done() {
    finishCounterTest(enrollment.enrollmentId);
    onDone();
  }
  // While the printer's question is open, Ctrl+Enter answers it; the button still goes on.
  useKeyBinding("Ctrl+Enter", done, { enabled: !answers.awaitingPrint });

  return (
    <section className={full.screen} aria-label="Test this counter">
      <div className={full.wrap}>
        <div className={full.head}>
          <h1>Set up this counter</h1>
          <p>
            Enrolled. A few checks now save a call during the first busy hour.
          </p>
        </div>
        <div className={cx(full.card, setup.card)}>
          <SetupRail
            state={state}
            current={4}
            note={
              <>
                The test receipt is recorded when{" "}
                {enrollment.enrolledByName ??
                  "the person who set this counter up"}{" "}
                signs in here, so the owner sees on the web Get started page
                that this counter prints. Anyone else can confirm it on{" "}
                <b>This counter</b>.
              </>
            }
          />
          <div className={setup.pane}>
            <div className={setup.form}>
              <StepHead
                step="Step 4 of 5"
                title="Test this counter"
                text="Four quick checks before anyone sells here. Each takes a few seconds."
              />
              <ol className={styles.checks}>
                <PrinterCheck
                  state={states.printer}
                  lastConfirmed={
                    enrollment.lastTestReceipt
                      ? {
                          at: enrollment.lastTestReceipt.confirmedAt,
                          printerName: enrollment.lastTestReceipt.printerName,
                        }
                      : enrollment.heldTestReceipt
                        ? {
                            at: enrollment.heldTestReceipt.printedAt,
                            printerName: enrollment.heldTestReceipt.printerName,
                          }
                        : null
                  }
                  answers={answers}
                  onAnswers={set}
                />
                <Check
                  state={states.drawer}
                  title="Cash drawer"
                  detail={
                    answers.drawer === "opened"
                      ? "Opened with the test receipt"
                      : answers.drawer === "none"
                        ? "No cash drawer at this counter"
                        : answers.drawer === "not_opened"
                          ? "Most drawers open from the printer: check the drawer's cable is in the printer's drawer port (DK), then print again."
                          : "Most drawers open when a receipt prints. Did it open with the test receipt?"
                  }
                  action={
                    answers.drawer === null ||
                    answers.drawer === "not_opened" ? (
                      <span className={styles.buttons}>
                        <button
                          type="button"
                          className={cx(ui.btn, ui.outline)}
                          onClick={() => set({ drawer: "opened" })}
                        >
                          It opened
                        </button>
                        {answers.drawer === null && (
                          <button
                            type="button"
                            className={cx(ui.btn, ui.ghost)}
                            onClick={() => set({ drawer: "not_opened" })}
                          >
                            It didn&apos;t
                          </button>
                        )}
                        <button
                          type="button"
                          className={cx(ui.btn, ui.ghost)}
                          onClick={() => set({ drawer: "none" })}
                        >
                          No drawer
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        className={cx(ui.btn, ui.ghost, ui.sm)}
                        onClick={() => set({ drawer: null })}
                      >
                        Change
                      </button>
                    )
                  }
                />
                <ScannerCheck
                  state={states.scanner}
                  answers={answers}
                  onAnswers={set}
                />
                <Check
                  state={states.offline}
                  title="Offline selling"
                  detail={offline.detail}
                />
              </ol>
              <div className={cx(ui.note, styles.help)}>
                <Icon name="info" />
                <div>
                  Nothing printed? Check the printer is on and has paper, then
                  press <b>Print again</b>. You can run every check later on{" "}
                  <b>This counter</b>.
                </div>
              </div>
              <div className={cx(ui.dfoot, setup.foot)}>
                <span className={styles.count}>
                  {checked} of 4 checked
                  {api && !api.reachable
                    ? " · the server can't be reached, and staff sign-in needs it"
                    : ""}
                </span>
                <button
                  type="button"
                  className={cx(
                    ui.btn,
                    answers.awaitingPrint ? ui.outline : ui.primary,
                    ui.lg,
                  )}
                  onClick={done}
                >
                  Continue to staff sign-in
                  <Icon name="arrow-right" />
                  {!answers.awaitingPrint && (
                    <KeyHint keys="Ctrl+Enter" onPrimary />
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function Check({
  state,
  title,
  detail,
  action,
  children,
}: {
  state: CheckState;
  title: string;
  detail: string;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <li
      className={cx(styles.check, state === "now" && styles.now)}
      aria-label={title}
      data-state={state}
    >
      <span className={cx(styles.mark, styles[state])} aria-hidden="true">
        {state === "ok" && <Icon name="check" />}
        {state === "problem" && <Icon name="alert-triangle" />}
      </span>
      <div className={styles.body}>
        <b>{title}</b>
        <small>{detail}</small>
        {children}
      </div>
      {action}
    </li>
  );
}

/** Print a test receipt, then say whether it came out: yes is kept until it can be recorded. */
function PrinterCheck({
  state,
  lastConfirmed,
  answers,
  onAnswers,
}: {
  state: CheckState;
  lastConfirmed: { at: number; printerName: string } | null;
  answers: CheckAnswers;
  onAnswers: (patch: Partial<CheckAnswers>) => void;
}) {
  const [printers, setPrinters] = useState<Printer[] | null>(null);
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<{
    printerName: string;
    at: Date;
  } | null>(
    lastConfirmed
      ? {
          printerName: lastConfirmed.printerName,
          at: new Date(lastConfirmed.at),
        }
      : null,
  );

  useEffect(() => {
    window.pos
      .listPrinters()
      .then((list) => {
        setPrinters(list);
        setSelected(list[0]?.name ?? "");
      })
      .catch(() => setPrinters([]));
  }, []);

  async function print() {
    setBusy(true);
    setMessage(null);
    try {
      const result = await window.pos.printTestReceipt({
        printerName: selected,
      });
      if (result.ok) onAnswers({ awaitingPrint: true });
      else setMessage(result.error ?? "The test receipt did not print.");
    } catch {
      setMessage("The test receipt did not print.");
    } finally {
      setBusy(false);
    }
  }

  async function cameOut() {
    setBusy(true);
    setMessage(null);
    try {
      const result = await window.pos
        .confirmTestReceipt({ printerName: selected })
        .catch(() => null);
      if (result?.ok) {
        setConfirmed({ printerName: selected, at: new Date() });
        onAnswers({ printed: true, awaitingPrint: false });
      } else
        setMessage(
          result && !result.ok
            ? result.error.message
            : "That wasn't saved. Try again, or carry on and confirm it later on This counter.",
        );
    } finally {
      setBusy(false);
    }
  }
  useKeyBinding("Ctrl+Enter", () => void cameOut(), {
    enabled: answers.awaitingPrint && !busy,
  });

  const name = (printerName: string) =>
    printers?.find((p) => p.name === printerName)?.displayName ?? printerName;
  const detail = answers.awaitingPrint
    ? "Did the test receipt come out, and is it readable?"
    : confirmed
      ? `${name(confirmed.printerName)} · test receipt printed ${time(confirmed.at)}`
      : printers === null
        ? "Looking for printers…"
        : printers.length === 0
          ? "No printers are installed in Windows on this computer."
          : "Prints a short receipt with this counter's name on it.";

  return (
    <Check
      state={message ? "problem" : state}
      title="Receipt printer"
      detail={message ?? detail}
      action={
        answers.awaitingPrint ? (
          <span className={styles.buttons}>
            <button
              type="button"
              className={cx(ui.btn, ui.primary)}
              onClick={() => void cameOut()}
              disabled={busy}
            >
              Yes, it printed
              <KeyHint keys="Ctrl+Enter" onPrimary />
            </button>
            <button
              type="button"
              className={cx(ui.btn, ui.ghost)}
              onClick={() => {
                onAnswers({ awaitingPrint: false });
                setMessage(
                  "Nothing came out. Check the printer is on, has paper and is the one chosen, then print again.",
                );
              }}
              disabled={busy}
            >
              No
            </button>
          </span>
        ) : printers && printers.length > 0 ? (
          <span className={styles.buttons}>
            {printers.length > 1 && (
              <span className={cx(ui.select, styles.printer)}>
                <select
                  aria-label="Printer"
                  className={ui.in}
                  value={selected}
                  onChange={(e) => setSelected(e.target.value)}
                  disabled={busy}
                >
                  {printers.map((p) => (
                    <option key={p.name} value={p.name}>
                      {p.displayName}
                    </option>
                  ))}
                </select>
                <Icon name="chevron-down" />
              </span>
            )}
            <button
              type="button"
              className={cx(ui.btn, ui.outline)}
              onClick={() => void print()}
              disabled={busy || !selected}
            >
              <Icon name="printer" />
              {busy
                ? "Printing…"
                : confirmed
                  ? "Print again"
                  : "Print test receipt"}
            </button>
          </span>
        ) : null
      }
    />
  );
}

/** A scanner types like a keyboard and ends with Enter, into the focused box. */
function ScannerCheck({
  state,
  answers,
  onAnswers,
}: {
  state: CheckState;
  answers: CheckAnswers;
  onAnswers: (patch: Partial<CheckAnswers>) => void;
}) {
  const [code, setCode] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (state === "now") input.current?.focus();
  }, [state]);
  function submit(event: FormEvent) {
    event.preventDefault();
    const value = code.trim();
    if (value.length < 4) return;
    onAnswers({ scanned: value, noScanner: false });
    setCode("");
  }
  return (
    <Check
      state={state}
      title="Barcode scanner"
      detail={
        answers.scanned
          ? `Read ${answers.scanned}`
          : answers.noScanner
            ? "No scanner at this counter: staff type or search instead"
            : "Scan any product on the shelf now"
      }
      action={
        answers.scanned || answers.noScanner ? (
          <button
            type="button"
            className={cx(ui.btn, ui.ghost, ui.sm)}
            onClick={() => onAnswers({ scanned: null, noScanner: false })}
          >
            Scan again
          </button>
        ) : (
          <button
            type="button"
            className={cx(ui.btn, ui.ghost)}
            onClick={() => onAnswers({ noScanner: true })}
          >
            No scanner
          </button>
        )
      }
    >
      {!answers.scanned && !answers.noScanner && (
        <form onSubmit={submit} className={styles.scan}>
          <Icon name="barcode-scan" />
          <input
            ref={input}
            className={cx(ui.in, ui.mono)}
            aria-label="Scan a barcode"
            placeholder="Waiting for a scan…"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
        </form>
      )}
    </Check>
  );
}
