"use client";

import Link from "next/link";
import { DISPLAY_LOCALE } from "@pharmaceylon/shared";
import css from "./signals-strip.module.css";

export type Signal = {
  key: string;
  label: string;
  /** Null while unknown: the signal is left out rather than shown as zero. */
  value: number | null;
  detail: string;
  href?: string;
  /** Warn when the count is above zero; neutral otherwise. */
  tone?: "danger" | "warn";
};

/** The row of small counts under the key figures (redesign, Dec 2026): what needs a look today,
 * each one a link to the list behind it. Colour only marks a count that is above zero. */
export function SignalsStrip({ signals, label }: { signals: Signal[]; label: string }) {
  const shown = signals.filter((signal) => signal.value != null);
  if (!shown.length) return null;
  return (
    <ul className={css.strip} aria-label={label}>
      {shown.map((signal) => {
        const active = (signal.value ?? 0) > 0;
        const body = (
          <>
            <span className={css.label}>
              <span
                className={`${css.dot}${active && signal.tone ? ` ${css[signal.tone]}` : ""}`}
                aria-hidden
              />
              {signal.label}
            </span>
            <strong className={css.value}>
              {signal.value!.toLocaleString(DISPLAY_LOCALE)}
            </strong>
            <span className={css.detail}>{signal.detail}</span>
          </>
        );
        return (
          <li key={signal.key}>
            {signal.href ? (
              <Link className={css.signal} href={signal.href}>
                {body}
              </Link>
            ) : (
              <div className={css.signal}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
