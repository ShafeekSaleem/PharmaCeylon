"use client";

import { useEffect, useMemo, useState } from "react";
import { DISPLAY_LOCALE } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { Modal, ModalButton, ModalFooter, SelectField } from "@/components/ui";
import { formatMoney } from "@/lib/money";
import { productsApi } from "../api/products-api";
import { Option } from "../components/product-edit-form";
import { BoxField } from "../components/product-fields";
import record from "../components/product-record.module.css";
import type { PriceSheet } from "../types";
import { ROUNDING, percentPrice } from "../utils/quick-edit-model";
import { saveQuickEdit } from "../utils/save-quick-edit";
import css from "./quick-edit.module.css";

const EXAMPLES = 4;
const count = (n: number) => n.toLocaleString(DISPLAY_LOCALE);
const products = (n: number) => `${count(n)} product${n === 1 ? "" : "s"}`;

/**
 * Raise or lower many prices at once. Every new price is worked out here first, so the button says
 * how many will change and the ones an NMRA maximum stops are left alone rather than half done.
 */
export function PercentDialog({
  listParams,
  listWords,
  selected,
  onClose,
  onSaved,
}: {
  /** The grid's own filters: "everything in this list" means what the grid shows. */
  listParams: string;
  /** "Every product you sell", or "Everything in this list". */
  listWords: string;
  selected: ReadonlySet<string>;
  onClose: () => void;
  onSaved: (message: string, failed: number) => void;
}) {
  const [sheet, setSheet] = useState<PriceSheet | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [which, setWhich] = useState<"selected" | "list">(selected.size ? "selected" : "list");
  const [way, setWay] = useState<"up" | "down">("up");
  const [percent, setPercent] = useState("");
  const [step, setStep] = useState("1");
  const [applyTo, setApplyTo] = useState<"stock" | "deliveries">("stock");
  const [progress, setProgress] = useState<number | null>(null);

  useEffect(() => {
    let current = true;
    productsApi
      // A selection can reach over several pages and filters, so it is looked up in the whole range.
      .priceSheet(which === "selected" ? "status=all" : listParams)
      .then((data) => current && setSheet(data))
      .catch((err) => current && setError(err instanceof Error ? err.message : "Couldn't load the prices"));
    return () => {
      current = false;
    };
  }, [listParams, which]);

  const typed = percent.trim();
  const amount = /^\d{1,3}(\.\d{1,2})?$/.test(typed) ? Number(typed) : null;
  const badAmount = typed !== "" && (amount === null || amount <= 0 || (way === "down" && amount >= 100) || amount > 500);
  const plan = useMemo(() => {
    const rows = (sheet?.items ?? []).filter((row) => which === "list" || selected.has(row.id));
    if (amount === null || badAmount) return { rows, moves: [], over: [] };
    const all = rows.map((row) => {
      const from = Number(row.price);
      return { ...row, from, to: percentPrice(from, way === "up" ? amount : -amount, Number(step)) };
    });
    const isOver = (row: (typeof all)[number]) => row.maximum !== null && row.to > Number(row.maximum) && row.to > row.from;
    return { rows, moves: all.filter((row) => row.to !== row.from && !isOver(row)), over: all.filter(isOver) };
  }, [amount, badAmount, selected, sheet, step, way, which]);

  async function save() {
    setError(null);
    setProgress(0);
    const results = await saveQuickEdit(
      plan.moves.map((row) => ({ productId: row.id, sellingPrice: row.to, priceWas: row.from })),
      { applyTo, source: "percent" },
      setProgress,
    );
    setProgress(null);
    const failed = results.filter((row) => !row.ok);
    const saved = results.length - failed.length;
    if (saved === 0) {
      setError(failed[0] && !failed[0].ok ? failed[0].message : "No price was changed");
      return;
    }
    const left = failed.length
      ? ` ${products(failed.length)} ${failed.length === 1 ? "was" : "were"} left as ${failed.length === 1 ? "it was" : "they were"}: ${failed[0] && !failed[0].ok ? failed[0].message : ""}`
      : "";
    onSaved(`${count(saved)} price${saved === 1 ? "" : "s"} changed.${left}`, failed.length);
  }

  const saving = progress !== null;
  const unpriced = which === "selected" && sheet ? selected.size - plan.rows.length : 0;
  return (
    <Modal
      open
      onClose={onClose}
      canDismiss={!saving}
      title="Change prices by %"
      description="A branch with its own price keeps it."
      footer={
        <ModalFooter className={record.footLine}>
          <span className={record.footNote} aria-live="polite">
            {saving ? `${count(progress)} of ${count(plan.moves.length)} saved` : ""}
          </span>
          <ModalButton onClick={onClose} disabled={saving}>
            Cancel
          </ModalButton>
          <ModalButton variant="primary" loading={saving} disabled={plan.moves.length === 0} onClick={() => void save()}>
            {plan.moves.length ? `Change ${count(plan.moves.length)} price${plan.moves.length === 1 ? "" : "s"}` : "Change prices"}
          </ModalButton>
        </ModalFooter>
      }
    >
      <div className={record.stack}>
        {error ? <Alert variant="error">{error}</Alert> : null}
        {selected.size ? (
          <div className={record.options} role="radiogroup" aria-label="Which products">
            <Option name="which" checked={which === "selected"} onPick={() => { setSheet(null); setWhich("selected"); }} title={`The ${count(selected.size)} you ticked`} sub="On every page" />
            <Option name="which" checked={which === "list"} onPick={() => { setSheet(null); setWhich("list"); }} title={listWords} sub="With the filters you have on" />
          </div>
        ) : null}
        <div className={record.two}>
          <div className={record.field}>
            <span className={record.label} id="percent-way">
              Prices go
            </span>
            <div className={`${record.chips} ${css.ways}`} role="group" aria-labelledby="percent-way">
              <button type="button" className={record.chip} aria-pressed={way === "up"} onClick={() => setWay("up")}>
                Up
              </button>
              <button type="button" className={record.chip} aria-pressed={way === "down"} onClick={() => setWay("down")}>
                Down
              </button>
            </div>
          </div>
          <BoxField
            label="By"
            suffix="%"
            inputMode="decimal"
            autoFocus
            value={percent}
            error={badAmount ? (way === "down" ? "A number between 0 and 100" : "A number between 0 and 500") : null}
            onValue={setPercent}
          />
          <SelectField label="Round" className={record.select} fullWidth value={step} onChange={setStep} options={ROUNDING} />
        </div>
        <div className={record.options} role="radiogroup" aria-label="Which stock gets the new price">
          <Option name="percent-apply" checked={applyTo === "stock"} onPick={() => setApplyTo("stock")} title="All stock, from now" sub="Counters get it at their next sync." />
          <Option name="percent-apply" checked={applyTo === "deliveries"} onPick={() => setApplyTo("deliveries")} title="New deliveries only" sub="Stock on the shelf keeps the printed price" />
        </div>

        {sheet === null && !error ? (
          <p className={record.quiet} role="status">
            Loading the prices…
          </p>
        ) : null}
        {plan.moves.length ? (
          <div className={record.card}>
            {plan.moves.slice(0, EXAMPLES).map((row) => (
              <div key={row.id} className={`${record.row} ${css.example}`}>
                <span className={record.rowMain}>
                  <span className={record.rowTitle}>{row.name}</span>
                </span>
                <span className={css.fromTo}>
                  <span className={record.quiet}>{formatMoney(row.from)}</span> to <strong>{formatMoney(row.to)}</strong>
                </span>
              </div>
            ))}
            {plan.moves.length > EXAMPLES ? (
              <p className={record.empty}>and {products(plan.moves.length - EXAMPLES)} more</p>
            ) : null}
          </div>
        ) : null}
        {plan.over.length ? (
          <div className={`${record.note} ${record.noteWarn}`}>
            <div>
              <strong>
                {products(plan.over.length)} would go over {plan.over.length === 1 ? "its" : "their"} NMRA maximum
              </strong>{" "}
              and {plan.over.length === 1 ? "stays" : "stay"} as {plan.over.length === 1 ? "it is" : "they are"}:{" "}
              {plan.over.slice(0, 3).map((row) => row.name).join(", ")}
              {plan.over.length > 3 ? ` and ${count(plan.over.length - 3)} more` : ""}.
            </div>
          </div>
        ) : null}
        {unpriced > 0 ? <p className={record.hint}>{products(unpriced)} you ticked {unpriced === 1 ? "has" : "have"} no price to change.</p> : null}
        {sheet && sheet.total > sheet.items.length ? (
          <p className={`${record.hint} ${record.hintWarn}`}>
            Only the first {count(sheet.max)} of {count(sheet.total)} prices can change at once. Filter the list into smaller parts.
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
