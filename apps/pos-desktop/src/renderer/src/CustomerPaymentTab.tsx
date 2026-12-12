import { useCallback, useEffect, useState, type FormEvent } from "react";
import type {
  CounterCustomerAccount,
  CounterCustomerPaymentMethod,
  CustomerPaymentReversed,
  CustomerPaymentTaken,
  CustomerView,
  DeviceState,
  LocalShift,
  Printer,
} from "../../shared/ipc-contract";
import d from "./Dispensing.module.css";
import styles from "./CashShift.module.css";
import { dayTime } from "./format";
import { Icon } from "./Icon";
import { invoke } from "./invoke";
import { KeyScope } from "./keymap";
import { minor, money } from "./sell-model";
import ui from "./ui.module.css";
import { cx, ErrorLine } from "./useAction";

export const METHOD_LABEL: Record<CounterCustomerPaymentMethod, string> = {
  cash: "Cash",
  card: "Card",
  mobile_wallet: "Mobile wallet",
};

/** "1,250.50" or "1250.5" → minor units; null when it isn't a positive amount. */
export function parseAmountMinor(text: string): number | null {
  const clean = text.replace(/,/g, "").trim();
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  const value = minor(clean);
  return value > 0 ? value : null;
}

type Sheet =
  | { kind: "take" }
  | { kind: "taken"; taken: CustomerPaymentTaken }
  | { kind: "reverse"; customerPaymentId: string }
  | { kind: "reversed"; reversed: CustomerPaymentReversed };

/**
 * Cash & shift → Customer payment: a customer pays back what they owe on credit. Cash goes into
 * the signed-in person's open shift drawer, so it is in the X and Z reports; card and mobile
 * wallet are recorded only. Oldest unpaid sales are paid first. Needs the server.
 */
export function CustomerPaymentTab({
  device,
  shift,
  online,
  printer,
  onDrawerChanged,
}: {
  device: DeviceState;
  shift: LocalShift | null;
  online: boolean;
  printer?: Printer | null;
  onDrawerChanged?: () => void;
}) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<CustomerView[] | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [account, setAccount] = useState<CounterCustomerAccount | null>(null);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [method, setMethod] = useState<CounterCustomerPaymentMethod>("cash");
  const [amountText, setAmountText] = useState("");
  const [reference, setReference] = useState("");
  const [reason, setReason] = useState("");
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [printMessage, setPrintMessage] = useState<string | null>(null);

  const me = device.staffSession?.staffUserId;
  const shiftMine = shift?.status === "open" && shift.staffUserId === me;
  const amountMinor = parseAmountMinor(amountText);
  const tooMuch = account !== null && amountMinor !== null && amountMinor > account.owesMinor;
  const cashBlocked = method === "cash" && !shiftMine;
  const canTake =
    online && account !== null && account.owesMinor > 0 && amountMinor !== null && !tooMuch && !cashBlocked;

  const loadAccount = useCallback((id: string) => {
    setAccountError(null);
    void invoke(() => window.pos.customerAccount({ customerId: id })).then((result) => {
      if (result.ok) {
        setAccount(result.value);
        return;
      }
      setAccount(null);
      setAccountError(result.error.message);
    });
  }, []);

  useEffect(() => {
    if (customerId && online) loadAccount(customerId);
  }, [customerId, online, loadAccount]);

  async function search(event: FormEvent) {
    event.preventDefault();
    setSearchError(null);
    if (!query.trim()) return;
    const result = await invoke(() => window.pos.searchCustomers({ q: query }));
    if (result.ok) setFound(result.value);
    else setSearchError(result.error.message);
  }

  function pick(id: string) {
    setCustomerId(id);
    setAccount(null);
    setAmountText("");
    setReference("");
    setActionError(null);
    setRequestId(crypto.randomUUID());
  }

  function openTake() {
    if (!canTake) return;
    setActionError(null);
    setSheet({ kind: "take" });
  }

  function openReverse(customerPaymentId: string) {
    setReason("");
    setActionError(null);
    setSheet({ kind: "reverse", customerPaymentId });
  }

  function closeSheet() {
    if (busy) return;
    const finished = sheet?.kind === "taken" || sheet?.kind === "reversed";
    setSheet(null);
    setActionError(null);
    setPrintMessage(null);
    if (finished && customerId) {
      setAmountText("");
      setReference("");
      setRequestId(crypto.randomUUID());
      loadAccount(customerId);
    }
  }

  async function take() {
    if (!account || amountMinor === null || busy) return;
    setBusy(true);
    setActionError(null);
    const result = await invoke(() =>
      window.pos.takeCustomerPayment({
        customerId: account.customerId,
        method,
        amountMinor,
        reference: method === "cash" ? null : reference.trim() || null,
        requestId,
      }),
    );
    setBusy(false);
    if (!result.ok) {
      setActionError(result.error.message);
      return;
    }
    setSheet({ kind: "taken", taken: result.value });
    if (result.value.method === "cash") onDrawerChanged?.();
  }

  async function reverse(customerPaymentId: string) {
    if (!account || reason.trim().length < 3 || busy) return;
    setBusy(true);
    setActionError(null);
    const result = await invoke(() =>
      window.pos.reverseCustomerPayment({
        customerId: account.customerId,
        customerPaymentId,
        reason: reason.trim(),
      }),
    );
    setBusy(false);
    if (!result.ok) {
      setActionError(result.error.message);
      return;
    }
    setSheet({ kind: "reversed", reversed: result.value });
    if (result.value.method === "cash") onDrawerChanged?.();
  }

  async function printReceipt(taken: CustomerPaymentTaken) {
    const printerName = printer?.name ?? "";
    if (!printerName) {
      setPrintMessage("No receipt printer is set up on this counter.");
      return;
    }
    const result = await window.pos.printCustomerPaymentReceipt({ ...taken, printerName });
    setPrintMessage(result.ok ? "Receipt sent to the printer." : (result.error ?? "The receipt did not print."));
  }

  if (!online) {
    return (
      <div className={cx(ui.panel, styles.payoutEmpty)}>
        <span className={cx(ui.kind, styles.emptyIcon)}>
          <Icon name="wifi-off" />
        </span>
        <div>
          <b>Customer payments need the server</b>
          <small>What a customer owes is kept on the server. Take payments once this counter is back online.</small>
        </div>
      </div>
    );
  }

  const reversing =
    sheet?.kind === "reverse" ? account?.payments.find((p) => p.customerPaymentId === sheet.customerPaymentId) : null;

  return (
    <div className={styles.payoutBody}>
      <div className={cx(ui.panel, styles.payoutList)}>
        <div className={ui.ph}>
          <h2>Find the customer</h2>
        </div>
        <form className={styles.inset} onSubmit={search} role="search">
          <input
            className={ui.in}
            aria-label="Customer name or mobile"
            placeholder="Name or mobile number"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </form>
        <ErrorLine error={searchError} />
        {found !== null && found.length === 0 && <p className={styles.wait}>No customer matches that.</p>}
        {found && found.length > 0 && (
          <ul className={styles.payoutQueue}>
            {found.map((c) => {
              const sel = c.customerId === customerId;
              return (
                <li key={c.customerId}>
                  <button
                    type="button"
                    className={cx(styles.payoutRow, sel && styles.payoutSel)}
                    aria-current={sel ? "true" : undefined}
                    onClick={() => pick(c.customerId)}
                  >
                    <span className={cx(ui.kind, styles.payoutIcon)}>
                      <Icon name="user" />
                    </span>
                    <span className={styles.payoutMain}>
                      <b>{c.fullName}</b>
                      <small>{c.phone ?? "No mobile number"}</small>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <section className={cx(ui.panel, styles.payoutDetail)} aria-label="Customer payment">
        {!customerId ? (
          <p className={styles.wait}>Find a customer to see what they owe on credit.</p>
        ) : accountError ? (
          <ErrorLine error={accountError} />
        ) : !account ? (
          <p className={styles.wait}>Loading what this customer owes…</p>
        ) : (
          <>
            <div className={styles.dh}>
              <span className={cx(ui.kind, styles.payoutKind)}>
                <Icon name="wallet" />
              </span>
              <div>
                <div className={ui.eyebrow}>Owes on credit</div>
                <h2>Rs {money(account.owesMinor)}</h2>
                <p className={styles.meta}>
                  {account.fullName}
                  {account.creditLimitMinor !== null ? ` · limit Rs ${money(account.creditLimitMinor)}` : ""}
                  {!account.creditAllowed ? " · credit is off" : ""}
                </p>
              </div>
            </div>

            {account.unpaidSales.length > 0 ? (
              <div className={cx(ui.kvs, styles.inset)} aria-label="Unpaid sales, oldest first">
                {account.unpaidSales.map((sale) => (
                  <div key={sale.saleId} className={ui.kv}>
                    <span>
                      {sale.invoiceNo} · {dayTime(sale.soldAt)}
                    </span>
                    <b>Rs {money(sale.unpaidMinor)}</b>
                  </div>
                ))}
              </div>
            ) : (
              <p className={styles.wait}>Nothing is owed. Every credit sale is paid.</p>
            )}

            {account.owesMinor > 0 && (
              <div className={styles.inset}>
                <div className={ui.seg} role="group" aria-label="Paid by">
                  {(Object.keys(METHOD_LABEL) as CounterCustomerPaymentMethod[]).map((m) => (
                    <button key={m} type="button" aria-pressed={method === m} onClick={() => setMethod(m)}>
                      {METHOD_LABEL[m]}
                    </button>
                  ))}
                </div>
                <div className={ui.label}>
                  <label htmlFor="customer-payment-amount">Amount</label>
                  <button
                    type="button"
                    className={cx(ui.btn, ui.ghost, ui.sm)}
                    onClick={() => setAmountText((account.owesMinor / 100).toFixed(2))}
                  >
                    All of it
                  </button>
                </div>
                <input
                  id="customer-payment-amount"
                  className={ui.in}
                  inputMode="decimal"
                  value={amountText}
                  onChange={(e) => setAmountText(e.target.value)}
                />
                {method !== "cash" && (
                  <>
                    <label className={ui.label} htmlFor="customer-payment-reference">
                      Reference <span>optional</span>
                    </label>
                    <input
                      id="customer-payment-reference"
                      className={ui.in}
                      maxLength={128}
                      value={reference}
                      onChange={(e) => setReference(e.target.value)}
                    />
                  </>
                )}
                {tooMuch && <ErrorLine error="That's more than the customer owes. Take what they owe or less." />}
                {cashBlocked && (
                  <ErrorLine error="Cash goes into your shift's drawer. Open your shift on This shift first." />
                )}
              </div>
            )}

            <div className={ui.dfoot}>
              <span className={styles.footText}>
                {method === "cash"
                  ? `Cash goes into ${device.enrollment?.counterLabel ?? "this till"}'s drawer. Oldest sales are paid first.`
                  : "Recorded against the customer. Oldest sales are paid first."}
              </span>
              <span className={ui.grow} />
              <button
                type="button"
                className={cx(ui.btn, ui.primary, ui.lg)}
                disabled={!canTake}
                onClick={openTake}
              >
                <Icon name="banknote" />
                Take payment
              </button>
            </div>

            {account.payments.length > 0 && (
              <>
                <h3 className={styles.inset}>Recent payments</h3>
                <ul className={styles.payoutQueue}>
                  {account.payments.map((p) => (
                    <li key={p.customerPaymentId} className={styles.payoutRow}>
                      <span className={styles.payoutMain}>
                        <b>
                          {p.paymentNo} · {METHOD_LABEL[p.method]}
                        </b>
                        <small>
                          {dayTime(p.createdAt)}
                          {p.takenBy ? ` · ${p.takenBy}` : ""} · {p.branchName}
                        </small>
                        {p.reversed && <span className={cx(ui.pill, ui.warn)}>Reversed</span>}
                      </span>
                      <span className={styles.payoutAmt}>Rs {money(p.amountMinor)}</span>
                      {!p.reversed && (
                        <button
                          type="button"
                          className={cx(ui.btn, ui.ghost, ui.sm)}
                          disabled={p.method === "cash" && !shiftMine}
                          title={p.method === "cash" && !shiftMine ? "Open your shift to hand cash back" : undefined}
                          onClick={() => openReverse(p.customerPaymentId)}
                        >
                          <Icon name="rotate-ccw" />
                          Reverse
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </section>

      {sheet && account && (
        <KeyScope active>
          <div className={d.scrim} onClick={closeSheet} aria-hidden="true" />
          <aside className={d.sheet} role="dialog" aria-modal="true" aria-labelledby="customer-payment-sheet-title">
            <div className={d.head}>
              <span className={d.kind}>
                <Icon name={sheet.kind === "taken" || sheet.kind === "reversed" ? "check-circle" : "banknote"} />
              </span>
              <div>
                <div className={ui.eyebrow}>{account.fullName}</div>
                <h2 id="customer-payment-sheet-title">
                  {sheet.kind === "take"
                    ? `Take Rs ${money(amountMinor ?? 0)} by ${METHOD_LABEL[method].toLowerCase()}`
                    : sheet.kind === "taken"
                      ? sheet.taken.alreadyApplied
                        ? "This payment was already taken"
                        : "Payment taken"
                      : sheet.kind === "reverse"
                        ? `Reverse ${reversing?.paymentNo ?? "payment"}`
                        : "Payment reversed"}
                </h2>
              </div>
              <button type="button" className={cx(ui.btn, ui.ghost, ui.sm)} onClick={closeSheet} disabled={busy}>
                Close
              </button>
            </div>
            <div className={d.body}>
              {sheet.kind === "take" && (
                <p>
                  {method === "cash"
                    ? "Put the cash in the drawer, then take the payment. It pays the oldest unpaid sales first."
                    : "Check the card or wallet payment went through, then record it. It pays the oldest unpaid sales first."}
                </p>
              )}
              {sheet.kind === "taken" && (
                <div className={cx(ui.kvs, styles.inset)}>
                  <div className={ui.kv}>
                    <span>Payment</span>
                    <b>{sheet.taken.paymentNo}</b>
                  </div>
                  <div className={ui.kv}>
                    <span>Paid</span>
                    <b>Rs {money(sheet.taken.amountMinor)}</b>
                  </div>
                  <div className={ui.kv}>
                    <span>Still owed</span>
                    <b>Rs {money(sheet.taken.owesMinor)}</b>
                  </div>
                  {sheet.taken.settledInvoiceNos.length > 0 && (
                    <div className={ui.kv}>
                      <span>Now paid in full</span>
                      <b>{sheet.taken.settledInvoiceNos.join(", ")}</b>
                    </div>
                  )}
                  {sheet.taken.expectedCashMinorAfter !== null && (
                    <div className={ui.kv}>
                      <span>Expected drawer now</span>
                      <b>Rs {money(sheet.taken.expectedCashMinorAfter)}</b>
                    </div>
                  )}
                </div>
              )}
              {sheet.kind === "reverse" && reversing && (
                <>
                  <p>
                    {reversing.method === "cash"
                      ? `Hand Rs ${money(reversing.amountMinor)} back out of the drawer. The customer owes it again.`
                      : `The customer owes Rs ${money(reversing.amountMinor)} again. Refund the ${METHOD_LABEL[reversing.method].toLowerCase()} payment the usual way.`}
                  </p>
                  <label className={ui.label} htmlFor="customer-payment-reason">
                    Reason
                  </label>
                  <input
                    id="customer-payment-reason"
                    className={ui.in}
                    maxLength={500}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </>
              )}
              {sheet.kind === "reversed" && (
                <div className={cx(ui.kvs, styles.inset)}>
                  <div className={ui.kv}>
                    <span>Payment</span>
                    <b>{sheet.reversed.paymentNo}</b>
                  </div>
                  <div className={ui.kv}>
                    <span>Owed now</span>
                    <b>Rs {money(sheet.reversed.owesMinor)}</b>
                  </div>
                  {sheet.reversed.expectedCashMinorAfter !== null && (
                    <div className={ui.kv}>
                      <span>Expected drawer now</span>
                      <b>Rs {money(sheet.reversed.expectedCashMinorAfter)}</b>
                    </div>
                  )}
                </div>
              )}
              <ErrorLine error={actionError} />
              {printMessage && <p className={ui.muted}>{printMessage}</p>}
            </div>
            <div className={d.foot}>
              {sheet.kind === "take" && (
                <>
                  <button type="button" className={cx(ui.btn, ui.outline)} onClick={closeSheet} disabled={busy}>
                    Cancel
                  </button>
                  <span className={ui.grow} />
                  <button
                    type="button"
                    className={cx(ui.btn, ui.primary, ui.lg)}
                    disabled={busy}
                    onClick={() => void take()}
                  >
                    {busy ? "Taking payment…" : "Take payment"}
                  </button>
                </>
              )}
              {sheet.kind === "reverse" && (
                <>
                  <button type="button" className={cx(ui.btn, ui.outline)} onClick={closeSheet} disabled={busy}>
                    Cancel
                  </button>
                  <span className={ui.grow} />
                  <button
                    type="button"
                    className={cx(ui.btn, ui.primary, ui.lg)}
                    disabled={busy || reason.trim().length < 3}
                    onClick={() => void reverse(sheet.customerPaymentId)}
                  >
                    {busy ? "Reversing…" : "Reverse payment"}
                  </button>
                </>
              )}
              {sheet.kind === "taken" && (
                <>
                  <button type="button" className={cx(ui.btn, ui.outline)} onClick={() => void printReceipt(sheet.taken)}>
                    <Icon name="printer" />
                    Print receipt
                  </button>
                  <span className={ui.grow} />
                  <button type="button" className={cx(ui.btn, ui.primary, ui.lg)} onClick={closeSheet}>
                    Done
                  </button>
                </>
              )}
              {sheet.kind === "reversed" && (
                <>
                  <span className={ui.grow} />
                  <button type="button" className={cx(ui.btn, ui.primary, ui.lg)} onClick={closeSheet}>
                    Done
                  </button>
                </>
              )}
            </div>
          </aside>
        </KeyScope>
      )}
    </div>
  );
}
