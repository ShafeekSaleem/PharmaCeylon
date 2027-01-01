"use client";

import { useEffect, useId, useRef, useState } from "react";
import { IconChevronDown } from "@/components/icons";
import { formatDate, formatMoney } from "../utils";
import { leftToPay, type UnpaidSale } from "./payments-display";
import css from "./payments.module.css";

/**
 * Choose which unpaid sales a payment goes to. The list drops over the fields below it, so the
 * dialog stays the same size. It opens as soon as it's shown, since asking to choose is asking for
 * the list. The list stays inside the dialog's own markup because the dialog's focus trap needs it
 * there.
 */
export function SalePicker({
  sales,
  chosen,
  onChange,
}: {
  sales: (UnpaidSale & { soldAt: string })[];
  /** The chosen sales' ids. */
  chosen: ReadonlySet<string>;
  onChange: (chosen: ReadonlySet<string>) => void;
}) {
  const [open, setOpen] = useState(true);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    function onPointer(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    // On window, so it runs before a raised dialog's own Esc listener and closes only the list.
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    }
    document.addEventListener("mousedown", onPointer);
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  const picked = sales.filter((sale) => chosen.has(sale.id));

  function toggle(saleId: string) {
    const next = new Set(chosen);
    if (!next.delete(saleId)) next.add(saleId);
    onChange(next);
  }

  return (
    <div
      ref={rootRef}
      className={css.picker}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <span id={`${id}-label`} className={css.pickerLabel}>
        Sales to pay
      </span>
      <button
        ref={triggerRef}
        type="button"
        className={css.pickerTrigger}
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-labelledby={`${id}-label ${id}-value`}
        onClick={() => setOpen((v) => !v)}
      >
        <span id={`${id}-value`} className={picked.length ? css.pickerValue : css.pickerEmpty}>
          {picked.length
            ? `${picked.length} ${picked.length === 1 ? "sale" : "sales"} · ${formatMoney(leftToPay(picked))}`
            : "Choose sales"}
        </span>
        <IconChevronDown size={14} aria-hidden />
      </button>
      {open ? (
        <div id={`${id}-list`} className={css.pickerList} role="group" aria-label="Unpaid sales, oldest first">
          {sales.map((sale) => {
            const ticked = chosen.has(sale.id);
            return (
              <label key={sale.id} className={`${css.saleRow}${ticked ? ` ${css.saleRowChosen}` : ""}`}>
                <input type="checkbox" aria-label={`Pay ${sale.invoiceNo}`} checked={ticked} onChange={() => toggle(sale.id)} />
                <span className={css.saleName}>
                  {sale.invoiceNo}
                  <span className={css.saleMeta}>{formatDate(sale.soldAt)}</span>
                </span>
                <span className={css.saleLeft}>{formatMoney(sale.unpaidAmount)}</span>
              </label>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
