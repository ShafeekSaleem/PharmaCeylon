"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { DISPLAY_LOCALE } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { IconAlertTriangle, IconBarcodeScan, IconCheck, IconCheckCircle, IconChevronRight, IconPrinter } from "@/components/icons";
import { ActionButton, PageHeader } from "@/components/ui";
import { ApiError } from "@/lib/api-error";
import { formatMoney } from "@/lib/money";
import { useAuth } from "@/lib/use-auth";
import { productsApi } from "../api/products-api";
import { PrintLabelsDialog } from "../components/print-labels-dialog";
import { BoxField } from "../components/product-fields";
import record from "../components/product-record.module.css";
import type { QueueProduct } from "../types";
import { barcodeSays, boughtIn, genericAndMaker, readWhole, unitPlural, unitWord } from "../utils/product-words";
import css from "./scan.module.css";

const FIRST_LOOK = 50;
const EVERYTHING = 500;
/** How many of the queue show before "See the other N". */
const QUEUE_ROWS = 7;

type Previous = { id: string; name: string; quantity: number; label: string | null; isPrimary: boolean };
type Scanned = {
  key: string;
  product: QueueProduct;
  barcodeId: string;
  code: string;
  quantity: number;
  made: boolean;
  /** Who had the code before, so Undo can give it back. */
  from: Previous | null;
};
type Clash = { code: string; owner: Previous };
type On = "one" | "pack" | "other";

const count = (n: number) => n.toLocaleString(DISPLAY_LOCALE);
const words = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

/**
 * Give products their barcodes one pack after another. Each scan saves at once and brings up the
 * next product; a code that belongs to another product changes nothing until someone says so.
 */
export function ScanBarcodesPage() {
  const router = useRouter();
  const { branchId } = useAuth();
  const [queue, setQueue] = useState<QueueProduct[] | null>(null);
  const [total, setTotal] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const [code, setCode] = useState("");
  const [on, setOn] = useState<On>("one");
  const [other, setOther] = useState("");
  const [clash, setClash] = useState<Clash | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [done, setDone] = useState<Scanned[]>([]);
  const [busy, setBusy] = useState(false);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [printing, setPrinting] = useState<string[] | null>(null);
  const scanRef = useRef<HTMLInputElement>(null);
  /** A scanner can send the next code before the last one has saved. */
  const working = useRef(false);
  /** What is in the box started arriving while the last code was saving, so it may not be for this product. */
  const early = useRef(false);
  const missed = useRef<string | null>(null);
  const last = useRef<string | null>(null);

  const load = useCallback(async (take: number) => {
    try {
      const data = await productsApi.barcodeQueue(take);
      setQueue(data.items);
      setTotal(data.total);
    } catch (err) {
      setQueue((now) => now ?? []);
      setError(words(err, "Couldn't load the products"));
    }
  }, []);
  useEffect(() => void load(FIRST_LOOK), [load, branchId]);

  const current = queue?.[0] ?? null;
  const pack = current?.unitsPerPack ?? 1;
  const quantity = on === "one" ? 1 : on === "pack" ? pack : readWhole(other);

  const focus = () => scanRef.current?.focus();
  useEffect(() => {
    if (current && !printing) scanRef.current?.focus();
  }, [current, printing]);

  /** The box is left alone: the next scan may already be arriving in it. */
  function reset() {
    setClash(null);
    setError(null);
    setOn("one");
    setOther("");
  }

  function choose(id: string) {
    setQueue((now) => {
      const picked = now?.find((row) => row.id === id);
      return picked ? [picked, ...now!.filter((row) => row.id !== id)] : now;
    });
    setNotice(null);
    setCode("");
    reset();
    window.scrollTo({ top: 0, behavior: "smooth" });
    focus();
  }

  function skip() {
    setQueue((now) => (now && now.length > 1 ? [...now.slice(1), now[0]!] : now));
    setNotice(null);
    setCode("");
    reset();
    focus();
  }

  /** The unit's own code is on: this product is finished. */
  function finish(product: QueueProduct) {
    const left = (queue ?? []).filter((row) => row.id !== product.id);
    setQueue(left);
    setTotal((n) => Math.max(0, n - 1));
    if (left.length === 0 && total > 1) void load(FIRST_LOOK);
  }

  async function save(product: QueueProduct, scanned: string, units: number, from: Previous | null) {
    const list = await productsApi.addBarcode(product.id, { code: scanned, quantity: units, moveHere: from !== null });
    const row = list.find((b) => b.code === scanned) ?? list.find((b) => b.code.endsWith(scanned) || scanned.endsWith(b.code));
    setStartedAt((at) => at ?? Date.now());
    setDone((now) => [
      { key: `${row?.id ?? scanned}-${now.length}`, product, barcodeId: row?.id ?? "", code: row?.code ?? scanned, quantity: units, made: false, from },
      ...now,
    ]);
    reset();
    if (units === 1) finish(product);
    else {
      // The box is done, but a counter still can't scan one of them.
      setNotice(`Saved for ${barcodeSays({ quantity: units, label: null }, product).what.toLocaleLowerCase()}. Now scan one ${unitWord(product.unit) ?? "unit"}, or skip.`);
    }
  }

  /** Who has a code now, and how it sits with them, so Undo can put it back the same. */
  async function ownerOf(scanned: string): Promise<Clash | null> {
    const { match } = await productsApi.lookup(scanned);
    if (!match) return null;
    const { product, quantity: units, label, isPrimary } = match;
    return { code: scanned, owner: { id: product.id, name: product.name, quantity: units, label, isPrimary } };
  }

  async function run(task: () => Promise<void>, fallback: string, scanned?: string) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (err) {
      const taken = scanned && err instanceof ApiError && err.code === "BARCODE_TAKEN";
      const owned = taken ? await ownerOf(scanned).catch(() => null) : null;
      if (owned) setClash(owned);
      else setError(words(err, fallback));
    } finally {
      working.current = false;
      setBusy(false);
      if (missed.current) tooSoon(missed.current);
      missed.current = null;
      focus();
    }
  }

  function tooSoon(scanned: string) {
    const says = `${scanned} came in before the last one had saved, so it wasn't used. Scan it again.`;
    setError((now) => (now ? `${now}. ${says}` : says));
  }

  function scan(raw: string) {
    const scanned = raw.replace(/\s/g, "");
    // Whatever happens to this code, the next scan starts in an empty box: two never join into one.
    setCode("");
    const wasEarly = early.current;
    early.current = false;
    if (!current || !scanned) return;
    if (working.current || wasEarly) {
      // A trigger held down sends the same code twice.
      if (scanned === last.current) return;
      if (working.current) missed.current = scanned;
      else tooSoon(scanned);
      return;
    }
    last.current = scanned;
    if (quantity === null || !(quantity >= 1)) {
      setError("Say how many the pack holds first");
      return;
    }
    void run(async () => {
      setNotice(null);
      setClash(null);
      const { match } = await productsApi.lookup(scanned);
      if (match && match.product.id === current.id) {
        setError(`${current.name} already has ${scanned}`);
        return;
      }
      // A register row nobody sells doesn't hold a code back.
      if (match && match.product.rangeStatus === "RANGED") {
        const { product, quantity: units, label, isPrimary } = match;
        setClash({ code: scanned, owner: { id: product.id, name: product.name, quantity: units, label, isPrimary } });
        return;
      }
      await save(current, scanned, quantity, null);
    }, `Couldn't save ${scanned}. Scan it again`, scanned);
  }

  function makeOne() {
    if (!current) return;
    const product = current;
    void run(async () => {
      const { codes, skipped } = await productsApi.makeBarcodes([product.id]);
      const made = codes[0];
      if (!made) throw new Error(skipped[0]?.message ?? "Couldn't make a barcode");
      const { product: saved } = await productsApi.detail(product.id);
      setStartedAt((at) => at ?? Date.now());
      setDone((now) => [
        {
          key: `${made.code}-${now.length}`, product, barcodeId: saved.barcodes?.find((b) => b.code === made.code)?.id ?? "",
          code: made.code, quantity: 1, made: true, from: null,
        },
        ...now,
      ]);
      reset();
      setNotice(null);
      finish(product);
    }, "Couldn't make a barcode");
  }

  function undo(row: Scanned) {
    void run(async () => {
      if (row.from) {
        // One step, so the code is never on neither of them.
        const { id, quantity: units, label, isPrimary } = row.from;
        await productsApi.addBarcode(id, { code: row.code, quantity: units, label, isPrimary, moveHere: true });
      } else await productsApi.removeBarcode(row.product.id, row.barcodeId);
      setDone((now) => now.filter((r) => r.key !== row.key));
      if (row.quantity === 1) setTotal((n) => n + 1);
      setQueue((now) => [row.product, ...(now ?? []).filter((r) => r.id !== row.product.id)]);
      reset();
      setNotice(row.from ? `Undone. ${row.code} is back on ${row.from.name}.` : null);
    }, "Couldn't undo that one");
  }

  const made = done.filter((row) => row.made).map((row) => row.product.id);
  const minutes = startedAt === null ? 0 : Math.max(1, Math.round((Date.now() - startedAt) / 60_000));
  const waiting = queue ?? [];
  const rows = showAll ? waiting : waiting.slice(0, QUEUE_ROWS);
  const hidden = total - rows.length;
  const about = (product: QueueProduct) =>
    [...genericAndMaker(product), product.qtyOnHand > 0 ? `${count(product.qtyOnHand)} in stock` : "None in stock"].join(" · ");

  const chips: Array<{ id: On; label: string }> = current
    ? [
        { id: "one", label: `One ${unitWord(current.unit) ?? "unit"}` },
        ...(pack > 1 ? [{ id: "pack" as const, label: boughtIn(current) }] : []),
        { id: "other", label: pack > 1 ? "Other pack" : "A pack" },
      ]
    : [];

  return (
    <div className={css.page}>
      <PageHeader
        title="Scan barcodes"
        description={
          queue === null
            ? "Pick up a pack, scan it, done."
            : total === 0
              ? "Every product you sell has a barcode."
              : `Pick up a pack, scan it, done. ${count(total)} product${total === 1 ? " still needs" : "s still need"} a barcode.`
        }
        actions={
          <>
            <ActionButton variant="secondary" icon={<IconPrinter size={15} />} onClick={() => setPrinting(made)}>
              Print labels
            </ActionButton>
            <ActionButton icon={<IconCheck size={15} />} onClick={() => router.push("/products")}>
              Done
            </ActionButton>
          </>
        }
      />

      <div className={css.columns}>
        <div className={css.main}>
          {current ? (
            <section className={`${record.card} ${css.now}`} aria-label="Scan this product">
              <div className={css.nowHead}>
                <div className={css.nowText} aria-live="polite">
                  <p className={css.small}>Scan the pack of</p>
                  <h2 className={css.nowName}>{current.name}</h2>
                  <p className={css.nowAbout}>
                    {[
                      ...genericAndMaker(current),
                      current.price ? formatMoney(current.price).replace(" ", "\u00a0") : "No price",
                      `${count(current.qtyOnHand)} in stock`,
                    ].join(" · ")}
                  </p>
                </div>
                <button type="button" className={css.button} onClick={skip} disabled={busy || waiting.length < 2}>
                  Skip
                </button>
              </div>
              <label className={`${record.input} ${css.scanBox}`}>
                <IconBarcodeScan size={24} className={record.scanIcon} aria-hidden />
                <input
                  ref={scanRef}
                  autoFocus
                  autoComplete="off"
                  spellCheck={false}
                  aria-label={`Barcode of ${current.name}`}
                  aria-describedby={error ? "scan-error" : undefined}
                  placeholder="Waiting for a scan"
                  value={code}
                  onChange={(e) => {
                    if (!code) early.current = working.current;
                    setCode(e.target.value);
                    // Nobody has read the answer to the last scan yet.
                    if (early.current) return;
                    setClash(null);
                    setError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter") return;
                    e.preventDefault();
                    scan(e.currentTarget.value);
                  }}
                />
              </label>
              <div className={css.onRow}>
                <span className={css.small}>This code is on</span>
                <div className={record.chips} role="group" aria-label="This code is on">
                  {chips.map((chip) => (
                    <button
                      key={chip.id}
                      type="button"
                      className={record.chip}
                      aria-pressed={on === chip.id}
                      onClick={() => {
                        setOn(chip.id);
                        setError(null);
                        if (chip.id !== "other") focus();
                      }}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
                <button type="button" className={`${record.headButton} ${css.make}`} disabled={busy} onClick={makeOne}>
                  No barcode on the pack? Make one
                </button>
              </div>
              {on === "other" ? (
                <BoxField
                  label="How many are in it"
                  className={css.other}
                  inputMode="numeric"
                  autoFocus
                  suffix={unitPlural(current.unit)}
                  value={other}
                  hint="One scan at the counter adds this many."
                  onValue={setOther}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") focus();
                  }}
                />
              ) : null}
              {error ? (
                <p id="scan-error" role="alert" className={`${record.hint} ${record.hintError}`}>
                  {error}
                </p>
              ) : null}
            </section>
          ) : queue !== null ? (
            <section className={`${record.card} ${css.finished}`}>
              <IconCheckCircle size={28} aria-hidden />
              <div>
                <h2 className={record.cardTitle}>Nothing left to scan</h2>
                <p className={record.cardSub}>Every product you sell has a barcode.</p>
              </div>
            </section>
          ) : (
            <section className={`${record.card} ${css.finished}`} role="status">
              <p className={record.cardSub}>Loading the products…</p>
            </section>
          )}
          {!current && error ? <Alert variant="error">{error}</Alert> : null}

          {clash && current ? (
            <div className={`${record.note} ${record.noteDanger} ${css.clash}`} role="alert">
              <IconAlertTriangle size={18} aria-hidden />
              <div>
                <strong>That code belongs to {clash.owner.name}.</strong> You scanned {clash.code}. Check the pack in your hand.
                Nothing was changed.
              </div>
              <button
                type="button"
                className={record.smallButton}
                disabled={busy}
                onClick={() => void run(() => save(current, clash.code, quantity && quantity >= 1 ? quantity : 1, clash.owner), "Couldn't move that barcode")}
              >
                Move it here
              </button>
            </div>
          ) : null}
          {notice ? <Alert variant="success" onClose={() => setNotice(null)}>{notice}</Alert> : null}

          {done.length ? (
            <section className={record.card} aria-label="Just scanned">
              <div className={record.cardHead}>
                <div className={record.cardHeadText}>
                  <h2 className={record.cardTitle}>Just scanned</h2>
                </div>
                <span className={css.small}>
                  {count(done.length)} in {minutes === 1 ? "a minute" : `${count(minutes)} minutes`}
                </span>
              </div>
              {done.map((row) => (
                <div key={row.key} className={record.row}>
                  <div className={record.rowMain}>
                    <span className={record.rowTitle}>{row.product.name}</span>
                    <span className={record.rowSub}>
                      {[
                        row.code,
                        row.made ? "your own code, print its label" : barcodeSays({ quantity: row.quantity, label: null }, row.product).what.toLocaleLowerCase(),
                        row.from ? `moved from ${row.from.name}` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </div>
                  <button
                    type="button"
                    className={css.button}
                    aria-label={`Undo ${row.product.name}`}
                    disabled={busy || !row.barcodeId}
                    onClick={() => undo(row)}
                  >
                    Undo
                  </button>
                </div>
              ))}
            </section>
          ) : null}
        </div>

        {waiting.length ? (
          <aside className={`${record.card} ${css.queue}`} aria-label="Need a barcode">
            <div className={record.cardHead}>
              <div className={record.cardHeadText}>
                <h2 className={record.cardTitle}>Need a barcode</h2>
                <p className={record.cardSub}>Most in stock first after this one</p>
              </div>
              <span className={css.badge}>{count(total)}</span>
            </div>
            {rows.map((row, i) => (
              <button
                key={row.id}
                type="button"
                className={`${css.queueRow}${i === 0 ? ` ${css.queueNow}` : ""}`}
                aria-current={i === 0 ? "true" : undefined}
                onClick={() => choose(row.id)}
              >
                <span className={record.rowMain}>
                  <span className={record.rowTitle}>{row.name}</span>
                  <span className={record.rowSub}>{about(row)}</span>
                </span>
                {i === 0 ? <span className={css.nowBadge}>Now</span> : <IconChevronRight size={15} className={css.chevron} aria-hidden />}
              </button>
            ))}
            {hidden > 0 && !(showAll && waiting.length >= EVERYTHING) ? (
              <div className={`${record.row} ${record.rowQuiet}`}>
                <button
                  type="button"
                  className={record.headButton}
                  onClick={() => {
                    setShowAll(true);
                    if (waiting.length < Math.min(total, EVERYTHING)) {
                      void productsApi.barcodeQueue(EVERYTHING).then(
                        // What is being scanned now, and anything skipped, keeps its place.
                        (data) => setQueue((now) => [...(now ?? []), ...data.items.filter((item) => !now?.some((row) => row.id === item.id))]),
                        (err) => setError(words(err, "Couldn't load the rest")),
                      );
                    }
                  }}
                >
                  See the other {count(hidden)}
                </button>
              </div>
            ) : null}
          </aside>
        ) : null}
      </div>

      {printing ? <PrintLabelsDialog productIds={printing} canMake onClose={() => setPrinting(null)} onMade={() => void load(FIRST_LOOK)} /> : null}
    </div>
  );
}
