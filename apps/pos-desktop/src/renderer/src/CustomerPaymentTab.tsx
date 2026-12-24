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
import { CustomerRow } from "./CustomerStrip";
import c from "./CustomerPaymentTab.module.css";
import { dayTime } from "./format";
import { Icon } from "./Icon";
import { invoke } from "./invoke";
import { KeyScope } from "./keymap";
import { TierBadge } from "./Loyalty";
import { shortRs } from "./loyalty-model";
import { minor, money } from "./sell-model";
import { Avatar } from "./Shell";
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

/** What a payment pays off, oldest sale first, as the server will: cents by sale. */
export function paysOff(
  unpaid: CounterCustomerAccount["unpaidSales"],
  amountMinor: number,
): Map<string, number> {
  let left = amountMinor;
  const out = new Map<string, number>();
  for (const sale of [...unpaid].sort((a, b) => a.soldAt.localeCompare(b.soldAt))) {
    const part = Math.min(left, sale.unpaidMinor);
    if (part <= 0) break;
    out.set(sale.saleId, part);
    left -= part;
  }
  return out;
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
  const [picked, setPicked] = useState<CustomerView | null>(null);
  const customerId = picked?.customerId ?? null;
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

  function pick(customer: CustomerView) {
    setPicked(customer);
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

  const setAmount = (value: number) => setAmountText((value / 100).toFixed(2));
  const paying = !tooMuch && amountMinor !== null ? amountMinor : 0;
  const pays = account ? paysOff(account.unpaidSales, paying) : new Map<string, number>();
  const oldest = account?.unpaidSales[0];
  const tier = picked?.rewards?.tier;

  const reversing =
    sheet?.kind === "reverse" ? account?.payments.find((p) => p.customerPaymentId === sheet.customerPaymentId) : null;

  return (
    <div className={cx(styles.payoutBody, c.body)}>
      <div className={cx(ui.panel, styles.payoutList)}>
        <form className={c.find} onSubmit={search} role="search">
          <Icon name="search" />
          <input
            aria-label="Customer name or mobile"
            placeholder="Name or mobile number, then Enter"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button
              type="button"
              className={cx(ui.btn, ui.ghost, ui.sm)}
              onClick={() => {
                setQuery("");
                setFound(null);
              }}
              aria-label="Clear the search"
            >
              <Icon name="x" />
            </button>
          )}
        </form>
        <ErrorLine error={searchError} />
        {found !== null && found.length === 0 && <p className={styles.wait}>No customer matches that.</p>}
        {found && found.length > 0 && (
          <ul className={c.found}>
            {found.map((row) => {
              const sel = row.customerId === customerId;
              return (
                <li key={row.customerId}>
                  <button
                    type="button"
                    className={cx(sel && c.sel)}
                    aria-current={sel ? "true" : undefined}
                    onClick={() => pick(row)}
                  >
                    <CustomerRow customer={row} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <section className={cx(ui.panel, styles.payoutDetail)} aria-label="Customer payment">
        {!picked ? (
          <p className={c.blank}>Find a customer to see what they owe on credit.</p>
        ) : accountError ? (
          <ErrorLine error={accountError} />
        ) : !account ? (
          <p className={c.blank}>Loading what this customer owes…</p>
        ) : (
          <>
            <header className={c.head}>
              <Avatar id={account.customerId} name={account.fullName} />
              <div className={c.name}>
                <h2>
                  {account.fullName}
                  {tier && <TierBadge name={tier.name} rank={tier.rank} />}
                </h2>
                <small>{picked.phone ?? "No mobile number"}</small>
              </div>
              <div className={c.owes}>
                <small>Owes on credit</small>
                <strong>Rs {money(account.owesMinor)}</strong>
                <small>
                  {!account.creditAllowed
                    ? "Credit is off"
                    : account.creditLimitMinor !== null
                      ? `of a Rs ${money(account.creditLimitMinor)} limit`
                      : "No limit set"}
                </small>
              </div>
            </header>

            <div className={c.columns}>
              <div className={c.records}>
                <h3>
                  Unpaid sales <small>Oldest is paid first</small>
                </h3>
                {account.unpaidSales.length > 0 ? (
                  <table className={c.table}>
                    <thead>
                      <tr>
                        <th scope="col">Unpaid sale</th>
                        <th scope="col">Left to pay</th>
                        <th scope="col">This pays</th>
                      </tr>
                    </thead>
                    <tbody>
                      {account.unpaidSales.map((sale) => {
                        const part = pays.get(sale.saleId) ?? 0;
                        return (
                          <tr key={sale.saleId}>
                            <td>
                              <b>{sale.invoiceNo}</b>
                              <small>{dayTime(sale.soldAt)}</small>
                            </td>
                            <td>Rs {money(sale.unpaidMinor)}</td>
                            <td>
                              {part > 0 ? (
                                <>
                                  <b className={c.pays}>Rs {money(part)}</b>
                                  <small>{part >= sale.unpaidMinor ? "Paid in full" : "Part paid"}</small>
                                </>
                              ) : (
                                "—"
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                ) : (
                  <p className={c.none}>Nothing is owed. Every credit sale is paid.</p>
                )}

                {account.payments.length > 0 && (
                  <>
                    <h3>Recent payments</h3>
                    <table className={c.table}>
                      <thead>
                        <tr>
                          <th scope="col">Payment</th>
                          <th scope="col">Amount</th>
                          <th scope="col">
                            <span className={c.hidden}>Reverse</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {account.payments.map((p) => (
                          <tr key={p.customerPaymentId}>
                            <td>
                              <b>
                                {p.paymentNo} · {METHOD_LABEL[p.method]}
                              </b>
                              <small>
                                {dayTime(p.createdAt)}
                                {p.takenBy ? ` · ${p.takenBy}` : ""} · {p.branchName}
                              </small>
                            </td>
                            <td>Rs {money(p.amountMinor)}</td>
                            <td>
                              {p.reversed ? (
                                <span className={cx(ui.pill, ui.warn)}>Reversed</span>
                              ) : (
                                <button
                                  type="button"
                                  className={cx(ui.btn, ui.outline, ui.sm)}
                                  disabled={p.method === "cash" && !shiftMine}
                                  title={
                                    p.method === "cash" && !shiftMine ? "Open your shift to hand cash back" : undefined
                                  }
                                  onClick={() => openReverse(p.customerPaymentId)}
                                >
                                  <Icon name="rotate-ccw" />
                                  Reverse
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                )}
              </div>

              {account.owesMinor > 0 && (
                <div className={c.take}>
                  <div>
                    <div className={c.label}>Paid by</div>
                    <div className={cx(ui.seg, c.seg)} role="group" aria-label="Paid by">
                      {(Object.keys(METHOD_LABEL) as CounterCustomerPaymentMethod[]).map((m) => (
                        <button key={m} type="button" aria-pressed={method === m} onClick={() => setMethod(m)}>
                          {METHOD_LABEL[m]}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className={c.label} htmlFor="customer-payment-amount">
                      Amount
                    </label>
                    <div className={c.money}>
                      <small aria-hidden="true">Rs</small>
                      <input
                        id="customer-payment-amount"
                        inputMode="decimal"
                        autoComplete="off"
                        placeholder="0.00"
                        value={amountText}
                        onChange={(e) => setAmountText(e.target.value)}
                      />
                    </div>
                    <div className={c.presets} role="group" aria-label="Amounts">
                      {oldest && account.unpaidSales.length > 1 && (
                        <button
                          type="button"
                          aria-pressed={amountMinor === oldest.unpaidMinor}
                          onClick={() => setAmount(oldest.unpaidMinor)}
                        >
                          Oldest sale, {shortRs(oldest.unpaidMinor / 100)}
                        </button>
                      )}
                      <button
                        type="button"
                        aria-pressed={amountMinor === account.owesMinor}
                        onClick={() => setAmount(account.owesMinor)}
                      >
                        All of it, {shortRs(account.owesMinor / 100)}
                      </button>
                    </div>
                  </div>
                  {method !== "cash" && (
                    <div>
                      <label className={c.label} htmlFor="customer-payment-reference">
                        Reference (optional)
                      </label>
                      <input
                        id="customer-payment-reference"
                        className={ui.in}
                        maxLength={128}
                        value={reference}
                        onChange={(e) => setReference(e.target.value)}
                      />
                    </div>
                  )}
                  {tooMuch && <ErrorLine error="That's more than the customer owes. Take what they owe or less." />}
                  {cashBlocked && (
                    <ErrorLine error="Cash goes into your shift's drawer. Open your shift on This shift first." />
                  )}
                  <dl className={c.sum}>
                    <dt>Owes now</dt>
                    <dd>Rs {money(account.owesMinor)}</dd>
                    <dt>This payment</dt>
                    <dd className={c.pays}>− Rs {money(paying)}</dd>
                    <dt>Owes after</dt>
                    <dd>Rs {money(account.owesMinor - paying)}</dd>
                  </dl>
                  <div className={c.go}>
                    <p>
                      {method === "cash"
                        ? `Cash goes into ${device.enrollment?.counterLabel ?? "this till"}'s drawer.`
                        : "Recorded against the customer."}
                    </p>
                    <button
                      type="button"
                      className={cx(ui.btn, ui.primary, c.takeBtn)}
                      disabled={!canTake}
                      onClick={openTake}
                    >
                      <Icon name="banknote" />
                      {paying > 0 ? `Take Rs ${money(paying)}` : "Take a payment"}
                    </button>
                  </div>
                </div>
              )}
            </div>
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
