import { useCallback, useEffect, useState } from "react";
import { counterCountStep, formatDisplayDate, type CounterCount } from "@pharmaceylon/shared";
import styles from "./CounterDocumentPane.module.css";
import work from "./CounterWork.module.css";
import { Icon } from "./Icon";
import { invoke } from "./invoke";
import { plural, qty, STOCKTAKE_PAGE } from "./stocktake-model";
import {
  changedCounts,
  countedSoFar,
  countStepLabel,
  invalidCounts,
  lastCountedBy,
  parseCount,
  type CountDraft,
} from "./stocktake-count-model";
import ui from "./ui.module.css";
import { cx } from "./useAction";

/** A count in the Counts filter of Counter work (W5 #67). */
export function CountCard({
  count,
  selected,
  onSelect,
}: {
  count: CounterCount;
  selected: boolean;
  onSelect: () => void;
}) {
  const counted = count.lines.filter((l) => l.countedQty !== null).length;
  return (
    <button type="button" className={work.card} aria-current={selected ? "true" : undefined} onClick={onSelect}>
      <span className={cx(ui.kind, work.kind)}>
        <Icon name="clipboard-list" />
      </span>
      <span className={work.cardMain}>
        <span className={work.cardTop}>
          <b>{count.title || "Stock count"}</b>
          <span className={cx(ui.mono, work.ref)}>{count.stocktakeNumber}</span>
        </span>
        <span className={work.desc}>
          {plural(count.lines.length, "line")}
          {count.status === "counting" ? ` · ${qty(counted)} counted` : ""}
          {count.areaLabel ? ` · ${count.areaLabel}` : ""}
          {count.blindCount ? " · Blind" : ""}
        </span>
        <span className={work.cardFoot}>
          <span className={cx(ui.pill, count.status === "counting" ? ui.ok : ui.brand)}>{countStepLabel(count)}</span>
          {count.scheduledFor && <span className={work.by}>Planned {formatDisplayDate(count.scheduledFor)}</span>}
        </span>
      </span>
    </button>
  );
}

/**
 * W5 #67 (D-W3): open a count, enter its lines and send it for review at the counter. Opening
 * freezes what the system expects; each saved line is recorded as counted by whoever is signed in
 * here (phones and the web add theirs the same way). A blind count shows no expected quantities.
 * Reviewing and approving stay on the web; posting the approved count is in Counter work.
 */
export function StocktakeCountDetail({
  countId,
  online,
  canAct,
  onDone,
  onRefused,
}: {
  countId: string;
  online: boolean;
  /** Nothing else at this counter is waiting to be confirmed. */
  canAct: boolean;
  /** Said in the list once the count has moved on. */
  onDone: (message: string) => void;
  /** Read the list again: the count may have moved on elsewhere. */
  onRefused: () => void;
}) {
  const [count, setCount] = useState<CounterCount | null>(null);
  const [draft, setDraft] = useState<CountDraft>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [limit, setLimit] = useState(STOCKTAKE_PAGE);
  const ready = online && canAct && !busy;

  const load = useCallback(async () => {
    const result = await invoke(() => window.pos.counterCount({ id: countId }));
    if (result.ok) setCount(result.value);
    else setError(result.error.message);
  }, [countId]);
  useEffect(() => {
    void load();
  }, [load]);

  if (!count)
    return (
      <section className={cx(ui.panel, work.detail)} aria-label="Stock count">
        {error ? (
          <p role="alert" className={ui.badText}>
            {error}
          </p>
        ) : null}
      </section>
    );

  const step = counterCountStep(count.status);
  const changes = changedCounts(count.lines, draft);
  const invalid = invalidCounts(count.lines, draft);
  const counted = countedSoFar(count.lines, draft);
  const allCounted = counted === count.lines.length;
  const shown = count.lines.slice(0, limit);

  async function save(): Promise<CounterCount | null> {
    if (!count || !changes.length) return count;
    const result = await invoke(() => window.pos.saveCounterCounts({ id: count.id, lines: changes }));
    if (!result.ok) {
      setError(result.error.message);
      onRefused();
      return null;
    }
    setCount(result.value);
    setDraft({});
    setSaved(`Saved ${plural(changes.length, "count")} as counted by you.`);
    return result.value;
  }

  async function run(action: "save" | "start" | "submit" | "complete") {
    if (!count || !ready) return;
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      if (action === "save") {
        await save();
        return;
      }
      // Sending it for review saves anything typed first, so nothing counted is left behind.
      if (action === "submit" && !(await save())) return;
      const result = await invoke(() => window.pos.counterCountStep({ id: count.id, step: action }));
      if (!result.ok) {
        setError(result.error.message);
        onRefused();
        return;
      }
      const v = result.value;
      if (action === "start") {
        await load();
        setSaved(v.alreadyApplied ? `${v.reference} was already open. Count its lines.` : `Opened ${v.reference}. Count its lines.`);
        onRefused();
        return;
      }
      onDone(
        action === "submit"
          ? `${v.alreadyApplied ? "Already sent" : "Sent"} ${v.reference} for review. It's reviewed and approved on the web, then posted here.`
          : `${v.alreadyApplied ? "Already closed" : "Closed"} ${v.reference}.`,
      );
    } finally {
      setBusy(false);
    }
  }

  const blocker = !online
    ? "Counting needs the server. This counter is offline."
    : !canAct
      ? "Confirm the action waiting at this counter first."
      : null;

  return (
    <section className={cx(ui.panel, work.detail)} aria-label={`Stock count ${count.stocktakeNumber}`}>
      <div className={work.dh}>
        <span className={cx(ui.kind, work.kind)}>
          <Icon name="clipboard-list" />
        </span>
        <div className={work.dhMain}>
          <div className={ui.eyebrow}>Stock count</div>
          <h2>{count.title || count.stocktakeNumber}</h2>
          <div className={work.meta}>
            <span>
              <Icon name="package" />
              {plural(count.lines.length, "line")}
              {count.areaLabel ? ` · ${count.areaLabel}` : ""}
            </span>
            {count.assignments.length > 0 && (
              <span>
                <Icon name="users" />
                {count.assignments.map((a) => a.user.fullName ?? "Someone").join(", ")}
              </span>
            )}
            {count.blindCount && (
              <span>
                <Icon name="lock" />
                Blind count: expected quantities stay hidden
              </span>
            )}
          </div>
        </div>
        <div className={work.dhRight}>
          <span className={cx(ui.pill, step === "count" ? ui.ok : ui.brand)}>{countStepLabel(count)}</span>
        </div>
      </div>

      <div className={styles.content}>
        {step === "start" && (
          <div className={cx(ui.note, styles.waiting)} role="note">
            <Icon name="info" />
            <div>
              Opening the count records what the system expects on each line now. Then count the shelves: you,
              phones and the web can all enter lines, and each is recorded against whoever entered it.
            </div>
          </div>
        )}
        {step === "complete" && (
          <div className={cx(ui.note, styles.waiting)} role="note">
            <Icon name="info" />
            <div>This count was posted before posting closed counts automatically. Closing it changes no stock.</div>
          </div>
        )}

        {step !== "complete" && (
          <table className={styles.lines}>
            <thead>
              <tr>
                <th>Product</th>
                <th>Batch</th>
                <th>Expiry</th>
                {!count.blindCount && <th className={styles.num}>Expected</th>}
                <th className={styles.num}>Counted</th>
                <th>Last counted by</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((line) => {
                const raw = draft[line.batchId] ?? (line.countedQty === null ? "" : String(line.countedQty));
                const bad = line.batchId in draft && raw.trim() !== "" && parseCount(raw) === null;
                return (
                  <tr key={line.id}>
                    <td>
                      {line.product.name}
                      <small className={styles.hint}> {line.product.sku}</small>
                    </td>
                    <td>{line.batch.batchNo}</td>
                    <td>{line.batch.expiryDate.slice(0, 7)}</td>
                    {!count.blindCount && (
                      <td className={styles.num}>{line.systemQty === null ? "—" : qty(line.systemQty)}</td>
                    )}
                    <td className={styles.num}>
                      {step === "count" ? (
                        <input
                          className={styles.count}
                          inputMode="numeric"
                          autoComplete="off"
                          aria-label={`Counted ${line.product.name} batch ${line.batch.batchNo}`}
                          aria-invalid={bad || undefined}
                          value={raw}
                          disabled={!ready}
                          onChange={(e) => setDraft((d) => ({ ...d, [line.batchId]: e.target.value }))}
                        />
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>{lastCountedBy(line) ?? "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {step !== "complete" && count.lines.length > shown.length && (
          <div className={styles.actions}>
            <small className={styles.hint}>{plural(count.lines.length - shown.length, "more line")}</small>
            <button type="button" className={cx(ui.btn, ui.outline)} onClick={() => setLimit((n) => n + STOCKTAKE_PAGE)}>
              Show {qty(Math.min(STOCKTAKE_PAGE, count.lines.length - shown.length))} more
            </button>
          </div>
        )}

        {saved && (
          <p role="status" className={styles.hint}>
            {saved}
          </p>
        )}
        {invalid > 0 && (
          <p role="alert" className={ui.badText}>
            {plural(invalid, "count")} {invalid === 1 ? "isn't" : "aren't"} a whole number of units.
          </p>
        )}
        {error && (
          <p role="alert" className={ui.badText}>
            {error}
          </p>
        )}

        <div className={styles.actions}>
          <small className={styles.hint}>
            {blocker ??
              (step === "count"
                ? `${qty(counted)} of ${qty(count.lines.length)} counted${changes.length ? ` · ${plural(changes.length, "change")} not saved` : ""}`
                : step === "start"
                  ? "Reviewing and approving happen on the web after it's sent."
                  : "")}
          </small>
          {step === "start" && (
            <button type="button" className={cx(ui.btn, ui.primary)} disabled={!ready} onClick={() => void run("start")}>
              <Icon name="clipboard-list" />
              {busy ? "Opening…" : "Open the count"}
            </button>
          )}
          {step === "count" && (
            <>
              <button
                type="button"
                className={cx(ui.btn, ui.outline)}
                disabled={!ready || !changes.length || invalid > 0}
                onClick={() => void run("save")}
              >
                <Icon name="edit" />
                Save counts
              </button>
              <button
                type="button"
                className={cx(ui.btn, ui.primary)}
                disabled={!ready || !allCounted || invalid > 0}
                title={allCounted ? undefined : "Count every line first"}
                onClick={() => void run("submit")}
              >
                <Icon name="arrow-right" />
                {busy ? "Sending…" : "Send for review"}
              </button>
            </>
          )}
          {step === "complete" && (
            <button type="button" className={cx(ui.btn, ui.primary)} disabled={!ready} onClick={() => void run("complete")}>
              <Icon name="check-circle" />
              {busy ? "Closing…" : "Close the count"}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
