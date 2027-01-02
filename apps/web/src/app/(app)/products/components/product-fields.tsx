"use client";

import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from "react";
import { IconBarcodeScan, IconSearch } from "@/components/icons";
import { CategoryPicker } from "@/components/ui";
import type { ProductCategory } from "../types";
import css from "./product-record.module.css";

type BoxFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "size" | "onChange" | "prefix"> & {
  label: string;
  /** Said in grey after the label: "optional", "own price". */
  note?: string;
  prefix?: string;
  suffix?: ReactNode;
  hint?: ReactNode;
  hintTone?: "ok" | "warn";
  error?: string | null;
  /** Differs from what is saved: the box is tinted until it is. */
  changed?: boolean;
  onValue: (value: string) => void;
};

/** A labelled box with its currency or unit inside it, as on the mockups. */
export const BoxField = forwardRef<HTMLInputElement, BoxFieldProps>(function BoxField(
  { label, note, prefix, suffix, hint, hintTone, error, changed, onValue, className, ...input },
  ref,
) {
  const id = useId();
  const below = error || hint;
  return (
    <div className={`${css.field}${className ? ` ${className}` : ""}`}>
      <label htmlFor={id} className={css.label}>
        {label}
        {note ? <span className={css.labelNote}> {note}</span> : null}
      </label>
      <span
        className={`${css.input}${changed ? ` ${css.inputChanged}` : ""}${error ? ` ${css.inputError}` : ""}${
          input.disabled ? ` ${css.inputOff}` : ""
        }`}
      >
        {prefix ? <span className={css.affix}>{prefix}</span> : null}
        <input
          {...input}
          ref={ref}
          id={id}
          autoComplete="off"
          aria-invalid={error ? true : undefined}
          aria-describedby={below ? `${id}-below` : undefined}
          onChange={(e) => onValue(e.target.value)}
        />
        {suffix ? <span className={css.affix}>{suffix}</span> : null}
      </span>
      {below ? (
        <p
          id={`${id}-below`}
          role={error ? "alert" : undefined}
          className={`${css.hint}${
            error ? ` ${css.hintError}` : hintTone === "ok" ? ` ${css.hintOk}` : hintTone === "warn" ? ` ${css.hintWarn}` : ""
          }`}
        >
          {error || hint}
        </p>
      ) : null}
    </div>
  );
});

export const MoneyField = forwardRef<HTMLInputElement, Omit<BoxFieldProps, "prefix">>(function MoneyField(props, ref) {
  return <BoxField ref={ref} prefix="LKR" inputMode="decimal" {...props} />;
});

/** The box a scanner types into: a barcode, then Enter. */
export const ScanField = forwardRef<
  HTMLInputElement,
  Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "size"> & {
    label: string;
    /** The label is read out but not drawn. */
    hideLabel?: boolean;
    large?: boolean;
    trailing?: ReactNode;
    hint?: ReactNode;
    error?: string | null;
    onValue: (value: string) => void;
    onEnter: (value: string) => void;
  }
>(function ScanField({ label, hideLabel, large, trailing, hint, error, onValue, onEnter, ...input }, ref) {
  const id = useId();
  return (
    <div className={css.field}>
      <label htmlFor={id} className={hideLabel ? css.srOnly : css.label}>
        {label}
      </label>
      <span className={`${css.input} ${large ? css.scanLarge : css.scan}${error ? ` ${css.inputError}` : ""}`}>
        <IconBarcodeScan size={large ? 20 : 18} className={css.scanIcon} aria-hidden />
        <input
          {...input}
          ref={ref}
          id={id}
          autoComplete="off"
          spellCheck={false}
          aria-describedby={error || hint ? `${id}-below` : undefined}
          onChange={(e) => onValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.ctrlKey || e.metaKey) return;
            // A scanner ends with Enter, which must not press the button a form would.
            e.preventDefault();
            onEnter(e.currentTarget.value);
          }}
        />
        {trailing}
      </span>
      {error || hint ? (
        <p id={`${id}-below`} role={error ? "alert" : undefined} className={`${css.hint}${error ? ` ${css.hintError}` : ""}`}>
          {error || hint}
        </p>
      ) : null}
    </div>
  );
});

export function Key({ children }: { children: ReactNode }) {
  return <kbd className={css.key}>{children}</kbd>;
}

/** A few likely categories as chips, and every category behind the last one. */
export function CategoryChips({
  categories,
  shown,
  value,
  onChange,
  hint,
  error,
}: {
  categories: ProductCategory[];
  /** The ids worth a chip, best first. */
  shown: string[];
  value: string;
  onChange: (id: string) => void;
  hint?: string;
  error?: string | null;
}) {
  const id = useId();
  const byId = new Map(categories.map((c) => [c.id, c]));
  const chips = [...new Set(value && !shown.includes(value) ? [value, ...shown] : shown)]
    .map((chipId) => byId.get(chipId))
    .filter((c): c is ProductCategory => Boolean(c));
  return (
    <div className={css.field}>
      <span id={id} className={css.label}>
        Category
      </span>
      <div className={css.chips} role="group" aria-labelledby={id}>
        {chips.map((c) => (
          <button
            key={c.id}
            type="button"
            className={css.chip}
            aria-pressed={c.id === value}
            onClick={() => onChange(c.id)}
          >
            {c.name}
          </button>
        ))}
        <span className={css.chipPickerWrap}>
          <IconSearch size={13} className={css.chipPickerIcon} aria-hidden />
          <CategoryPicker
            categories={categories}
            value=""
            onChange={onChange}
            label="All categories"
            placeholder="All categories"
            compact
            className={css.chipPicker}
          />
        </span>
      </div>
      {error ? (
        <p role="alert" className={`${css.hint} ${css.hintError}`}>
          {error}
        </p>
      ) : hint ? (
        <p className={css.hint}>{hint}</p>
      ) : null}
    </div>
  );
}

