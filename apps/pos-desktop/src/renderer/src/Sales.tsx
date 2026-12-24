import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { CompletedSale, CounterSaleRow, Printer, SaleActivity } from "../../shared/ipc-contract";
import { shortDay, time } from "./format";
import { Icon } from "./Icon";
import { invoke } from "./invoke";
import { KeyHint } from "./KeyHint";
import { inField, useKeyBinding } from "./keymap";
import { activityTitle, activityWho, paymentWords, saleRowLine, saleStatus } from "./sales-model";
import { minor, money, moveSelection } from "./sell-model";
import r from "./Returns.module.css";
import s from "./Sell.module.css";
import x from "./Sales.module.css";
import ui from "./ui.module.css";
import { VoidSaleSheet } from "./VoidSaleSheet";

const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");
const rs = (amount: string) => `Rs ${money(minor(amount))}`;

type Scope = "shift" | "today";
type Detail = {
  sale: CompletedSale;
  status: string;
  customerName: string | null;
  activity: SaleActivity[];
  canVoid: boolean;
};

function StatusPill({ status }: { status: string }) {
  const { label, tone } = saleStatus(status);
  return <span className={cx(ui.pill, ui[tone])}>{label}</span>;
}

/**
 * SH1 #530 PR 10 (board ShPosSales): the counter's Sales page. This shift's sales, or every sale
 * at the branch today, newest first; scan or type a receipt, phone or amount to find one. A sale
 * opens beside the list with what happened to it, and from there its receipt prints again
 * (recorded on the sale), its items go back on the Returns page, and the team can add a note.
 * PR 11: one from the shift still open here can be voided with a manager's PIN.
 */
export function Sales({
  active = true,
  hasShift,
  onReturn,
}: {
  active?: boolean;
  /** A shift is open on this till, so "This shift" has something to show. */
  hasShift: boolean;
  /** Return items: opens the Returns page on this receipt. */
  onReturn: (invoiceNo: string) => void;
}) {
  const [scope, setScope] = useState<Scope>(hasShift ? "shift" : "today");
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<CounterSaleRow[] | null>(null);
  const [total, setTotal] = useState(0);
  // The rows on screen answer a search, which covers every day at the branch, not the scope.
  const [searched, setSearched] = useState(false);
  const [shiftNumber, setShiftNumber] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [printers, setPrinters] = useState<Printer[]>([]);
  const [printer, setPrinter] = useState("");
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [voiding, setVoiding] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  // Arrowing down the list opens sale after sale; only the last one asked for may land.
  const detailGeneration = useRef(0);

  useEffect(() => {
    if (!hasShift && scope === "shift") setScope("today");
  }, [hasShift, scope]);

  const load = useCallback(async () => {
    const mine = ++generation.current;
    setListError(null);
    const q = query.trim();
    const result = await invoke(() => window.pos.salesList({ scope, ...(q ? { q } : {}) }));
    if (mine !== generation.current) return;
    setSearched(Boolean(q));
    if (result.ok) {
      setRows(result.value.sales);
      setTotal(result.value.total);
      setShiftNumber(result.value.shiftNumber);
    } else {
      setRows([]);
      setTotal(0);
      setListError(result.error.message);
    }
  }, [scope, query]);

  // Typing waits a moment; a scanned receipt arrives whole and searches the same way.
  useEffect(() => {
    if (!active) return;
    if (!query) {
      void load();
      return;
    }
    const timer = window.setTimeout(() => void load(), 300);
    return () => window.clearTimeout(timer);
  }, [active, load, query]);

  useEffect(() => {
    if (!active) return;
    searchRef.current?.focus();
    void window.pos
      .listPrinters()
      .then((list) => {
        setPrinters(list);
        setPrinter((current) => (list.some((p) => p.name === current) ? current : (list[0]?.name ?? "")));
      })
      .catch(() => setPrinters([]));
  }, [active]);

  const open = useCallback(async (row: CounterSaleRow) => {
    const mine = ++detailGeneration.current;
    setSelected(row.saleId);
    setDetail(null);
    setDetailError(null);
    setMessage(null);
    setNote("");
    setVoiding(false);
    const result = await invoke(() => window.pos.saleDetail({ invoiceNo: row.invoiceNo }));
    if (mine !== detailGeneration.current) return;
    if (result.ok) setDetail(result.value);
    else setDetailError(result.error.message);
  }, []);

  /** Reads the open sale again (after a reprint, or coming back from a return). */
  const refreshOpen = useCallback(async (invoiceNo: string) => {
    const mine = detailGeneration.current;
    const again = await invoke(() => window.pos.saleDetail({ invoiceNo }));
    if (mine === detailGeneration.current && again.ok) setDetail(again.value);
  }, []);

  // Back from Returns: the sale may be refunded now, so its status and activity are read again.
  const openInvoice = useRef<string | null>(null);
  openInvoice.current = detail?.sale.invoiceNo ?? null;
  useEffect(() => {
    if (active && openInvoice.current) void refreshOpen(openInvoice.current);
  }, [active, refreshOpen]);

  const index = rows?.findIndex((row) => row.saleId === selected) ?? -1;

  useKeyBinding(
    "F6",
    () => {
      searchRef.current?.focus();
      searchRef.current?.select();
    },
    { enabled: active },
  );
  useKeyBinding(
    ["ArrowUp", "ArrowDown"],
    (event) => {
      if (inField(event.target) && event.target !== searchRef.current) return false;
      if (!rows?.length) return false;
      const next = rows[moveSelection(index, event.key === "ArrowUp" ? -1 : 1, rows.length)];
      if (next) void open(next);
    },
    { inFields: true, repeat: true, enabled: active },
  );
  useKeyBinding("F9", () => void reprint(), { enabled: active && Boolean(detail) && Boolean(printer) && !busy });
  useKeyBinding("F8", () => {
    if (detail) onReturn(detail.sale.invoiceNo);
  }, {
    enabled: active && Boolean(detail) && detail?.status !== "voided" && detail?.status !== "refunded",
  });

  async function reprint() {
    if (!detail || !printer || busy) return;
    const mine = detailGeneration.current;
    setBusy(true);
    setMessage(null);
    const result = await window.pos
      .reprintSale({ invoiceNo: detail.sale.invoiceNo, printerName: printer })
      .catch(() => ({ ok: false, error: "The receipt did not print." }));
    setBusy(false);
    // Another sale was opened while this one printed: its panel isn't this result's.
    if (mine !== detailGeneration.current) return;
    if (!result.ok) {
      setMessage({ text: result.error ?? "The receipt did not print.", bad: true });
      return;
    }
    setMessage({ text: result.error ?? "Receipt printed again, marked REPRINT.", bad: Boolean(result.error) });
    await refreshOpen(detail.sale.invoiceNo);
  }

  async function addNote(event: FormEvent) {
    event.preventDefault();
    const body = note.trim();
    if (!detail || !body || busy) return;
    const saleId = detail.sale.saleId;
    setBusy(true);
    const result = await invoke(() => window.pos.addSaleNote({ saleId, body }));
    setBusy(false);
    if (result.ok) {
      setNote("");
      setDetail((d) => (d && d.sale.saleId === saleId ? { ...d, activity: [result.value, ...d.activity] } : d));
    } else setMessage({ text: result.error.message, bad: true });
  }

  /** After a void went through, or was sent and not answered: close, say so and read it all again. */
  async function afterVoid(text: string, bad: boolean) {
    setVoiding(false);
    setMessage({ text, bad });
    await Promise.all([detail ? refreshOpen(detail.sale.invoiceNo) : null, load()]);
  }

  const sale = detail?.sale;

  return (
    <div className={x.sales} aria-label="Sales">
      <section className={cx(ui.panel, x.listPanel)} aria-label="Sales at this branch">
        <div className={x.head}>
          <h1>Sales</h1>
          <div className={cx(ui.seg, x.seg)} role="group" aria-label="Which sales">
            <button
              type="button"
              aria-pressed={scope === "shift"}
              onClick={() => setScope("shift")}
              disabled={!hasShift}
              title={hasShift ? undefined : "No shift is open on this till."}
            >
              This shift{scope === "shift" && rows && !searched ? ` · ${total}` : ""}
            </button>
            <button type="button" aria-pressed={scope === "today"} onClick={() => setScope("today")}>
              Whole branch today{scope === "today" && rows && !searched ? ` · ${total}` : ""}
            </button>
          </div>
        </div>
        <form
          className={cx(s.search, x.search)}
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            void load();
          }}
        >
          <Icon name="barcode-scan" />
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Scan a receipt, or type INV-…, a phone or an amount"
            aria-label="Scan a receipt, or type a receipt number, phone or amount"
            autoComplete="off"
            spellCheck={false}
          />
          <KeyHint keys="F6" small />
        </form>
        {listError && (
          <p role="alert" className={cx(ui.badText, x.pad)}>
            {listError}
          </p>
        )}
        <ul className={x.rows} aria-label="Sales">
          {rows !== null && rows.length === 0 && !listError && (
            <li className={r.none}>
              {searched ? "No sales match on any day at this branch. Try another number." : "No sales yet."}
            </li>
          )}
          {(rows ?? []).map((row) => (
            <li key={row.saleId}>
              <button
                type="button"
                className={cx(x.row, row.saleId === selected && x.rowOn)}
                aria-current={row.saleId === selected ? "true" : undefined}
                onClick={() => void open(row)}
              >
                <span className={x.rowMain}>
                  <span>
                    <b className={ui.mono}>{row.invoiceNo}</b>
                    <small>
                      {" · "}
                      {searched ? `${shortDay(new Date(row.soldAt))} ` : ""}
                      {time(new Date(row.soldAt))}
                    </small>
                  </span>
                  <small className={x.ellipsis}>{saleRowLine(row)}</small>
                </span>
                <b className={cx(x.amount, row.displayStatus === "voided" && x.struck)}>{rs(row.grandTotal)}</b>
                <StatusPill status={row.displayStatus} />
              </button>
            </li>
          ))}
        </ul>
        <p className={x.foot}>
          {rows === null
            ? "Loading sales…"
            : `Showing ${rows.length} of ${total} sale${total === 1 ? "" : "s"}${
                searched
                  ? " at this branch, all dates"
                  : scope === "shift"
                    ? ` this shift${shiftNumber ? ` (${shiftNumber})` : ""}`
                    : " at this branch today"
              } · newest first`}
        </p>
      </section>

      <section className={cx(ui.panel, x.detail)} aria-label={sale ? `Sale ${sale.invoiceNo}` : "Sale"}>
        {!selected && <p className={r.none}>Pick a sale to see it here, reprint it or return items.</p>}
        {selected && !detail && !detailError && <p className={r.none}>Opening the sale…</p>}
        {detailError && (
          <p role="alert" className={cx(ui.badText, x.pad)}>
            {detailError}
          </p>
        )}
        {detail && sale && (
          <>
            <div className={x.detailBody}>
              <div className={x.detailHead}>
                <h2 className={ui.mono}>{sale.invoiceNo}</h2>
                <StatusPill status={detail.status} />
              </div>
              <p className={x.meta}>
                {shortDay(new Date(sale.soldAt))} {time(new Date(sale.soldAt))}
                {sale.sellerName ? ` · ${sale.sellerName}` : ""}
                {detail.customerName ? ` · ${detail.customerName}` : ""}
              </p>
              <ul className={x.items} aria-label="Items">
                {sale.lines.map((line, i) => (
                  <li key={`${line.name}-${i}`}>
                    <span>
                      <b>{line.name}</b>
                      <small>
                        {line.qty} × {rs(line.unitPrice)}
                      </small>
                    </span>
                    <b>{rs(line.lineTotal)}</b>
                  </li>
                ))}
              </ul>
              <div className={x.total}>
                <span>Total</span>
                <span>{rs(sale.grandTotal)}</span>
              </div>
              <p className={x.paid}>
                Paid by {paymentWords(sale.payments.filter((p) => Number(p.amount) > 0).map((p) => p.method))}
              </p>

              <div className={ui.eyebrow}>What happened</div>
              <ol className={x.activity} aria-label="What happened">
                {detail.activity.map((entry) => (
                  <li key={entry.id}>
                    <span className={x.when}>{time(new Date(entry.at))}</span>
                    <span>
                      <b>{activityTitle(entry)}</b>
                      {entry.body && <span className={x.noteBody}>{entry.body}</span>}
                      {activityWho(entry) && <small>{activityWho(entry)}</small>}
                    </span>
                  </li>
                ))}
                {detail.activity.length === 0 && <li className={x.quiet}>Nothing recorded yet.</li>}
              </ol>
              <form className={x.noteForm} onSubmit={(e) => void addNote(e)}>
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={1000}
                  placeholder="Add a note for the team…"
                  aria-label="Add a note for the team"
                />
                <button type="submit" className={cx(ui.btn, ui.outline)} disabled={!note.trim() || busy}>
                  Add note
                </button>
              </form>
              {message && (
                <p role="status" className={message.bad ? ui.badText : ui.okText}>
                  {message.text}
                </p>
              )}
            </div>

            <div className={x.actions}>
              {printers.length > 1 && (
                <div className={ui.select}>
                  <select
                    className={ui.in}
                    value={printer}
                    onChange={(e) => setPrinter(e.target.value)}
                    aria-label="Receipt printer"
                  >
                    {printers.map((p) => (
                      <option key={p.name} value={p.name}>
                        {p.displayName}
                      </option>
                    ))}
                  </select>
                  <Icon name="chevron-down" />
                </div>
              )}
              <div className={x.actionGrid}>
                <button
                  type="button"
                  className={cx(ui.btn, ui.primary, ui.lg)}
                  onClick={() => void reprint()}
                  disabled={!printer || busy}
                  title={printer ? undefined : "No printer is installed."}
                >
                  <Icon name="printer" />
                  Reprint receipt
                  <KeyHint keys="F9" small />
                </button>
                <button
                  type="button"
                  className={cx(ui.btn, ui.outline, ui.lg)}
                  onClick={() => onReturn(sale.invoiceNo)}
                  disabled={detail.status === "voided" || detail.status === "refunded"}
                >
                  <Icon name="rotate-ccw" />
                  Return items
                  <KeyHint keys="F8" small />
                </button>
                {detail.canVoid && (
                  <button
                    type="button"
                    className={cx(ui.btn, ui.outline, ui.lg, x.void)}
                    onClick={() => setVoiding(true)}
                    disabled={busy}
                  >
                    <Icon name="ban" />
                    Void sale
                  </button>
                )}
              </div>
              {detail.canVoid && (
                <p className={x.voidHint}>
                  Void is for a sale rung up by mistake, this shift only and with a manager PIN. After the shift, use
                  Return items.
                </p>
              )}
            </div>
          </>
        )}
      </section>
      {voiding && detail && (
        <VoidSaleSheet
          sale={detail.sale}
          customerName={detail.customerName}
          onClose={() => setVoiding(false)}
          onVoided={(text) => void afterVoid(text, false)}
          onUncertain={(text) => void afterVoid(text, true)}
        />
      )}
    </div>
  );
}
