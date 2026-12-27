"use client";

import { useEffect, useRef, useState } from "react";
import { DISPLAY_LOCALE } from "@pharmaceylon/shared";
import { IconCalendar } from "@/components/icons";
import { DateRangeField } from "@/components/ui";
import css from "../sales.module.css";

export type DatePreset = "today" | "yesterday" | "7d" | "30d" | "custom";
export type FixedDatePreset = Exclude<DatePreset, "custom">;

export const DATE_PRESETS: { id: FixedDatePreset; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "7d", label: "7 days" },
  { id: "30d", label: "30 days" },
];

/**
 * The chosen dates in a few characters, to sit where "Pick dates" was: "28 Nov – 27 Dec". The
 * year shows only when a date is outside this one, so a range across New Year still reads right.
 */
export function pickedDatesLabel(from: string, to: string, today: string): string {
  const withYear = [from, to].some((key) => key && key.slice(0, 4) !== today.slice(0, 4));
  const day = (key: string) =>
    new Date(`${key}T00:00:00Z`).toLocaleDateString(DISPLAY_LOCALE, {
      day: "numeric",
      month: "short",
      ...(withYear ? { year: "2-digit" as const } : {}),
      timeZone: "UTC",
    });
  if (from && to) return from === to ? day(from) : `${day(from)} – ${day(to)}`;
  if (from) return `From ${day(from)}`;
  if (to) return `Up to ${day(to)}`;
  return "Any date";
}

type Props = {
  preset: DatePreset;
  from: string;
  to: string;
  /** Today where the business is, `YYYY-MM-DD`. */
  today: string;
  onPreset: (preset: FixedDatePreset) => void;
  onFromChange: (from: string) => void;
  onToChange: (to: string) => void;
};

/**
 * The dates of the list. "Pick dates" opens its From and To in a small panel under the button
 * and shows the chosen range in the button itself, which keeps one width: choosing dates never
 * moves the other options.
 */
export function SalesDateControl({ preset, from, to, today, onPreset, onFromChange, onToChange }: Props) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const pickRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDown(event: MouseEvent) {
      const target = event.target as HTMLElement;
      // The calendar opens in a portal on <body>, so a day pressed in it is outside `wrapRef`.
      if (wrapRef.current?.contains(target) || target.closest("[role='dialog']")) return;
      setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setOpen(false);
      pickRef.current?.focus();
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const custom = preset === "custom";
  const picked = pickedDatesLabel(from, to, today);

  return (
    <div className={css.dateControls} ref={wrapRef}>
      <div className={css.dateSeg} role="group" aria-label="Dates">
        {DATE_PRESETS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={preset === id}
            onClick={() => {
              setOpen(false);
              onPreset(id);
            }}
          >
            {label}
          </button>
        ))}
        <button
          ref={pickRef}
          type="button"
          className={css.datePick}
          aria-pressed={custom}
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-label={custom ? `Pick dates: ${picked}` : "Pick dates"}
          onClick={() => setOpen((current) => !current)}
        >
          <IconCalendar size={14} aria-hidden />
          <span className={css.datePickLabel}>{custom ? picked : "Pick dates"}</span>
        </button>
      </div>
      {open ? (
        <div className={css.datePanel} role="dialog" aria-label="Pick dates">
          <DateRangeField
            label="Sale dates"
            className={css.dateRange}
            from={from}
            to={to}
            onFromChange={onFromChange}
            onToChange={onToChange}
          />
        </div>
      ) : null}
    </div>
  );
}
