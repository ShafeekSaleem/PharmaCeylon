"use client";

import { useEffect, useState } from "react";
import { canSnoozeDailyWorkItem, DISPLAY_LOCALE, type DailyWorkItem } from "@pharmaceylon/shared";
import { apiJson } from "@/lib/auth-client";
import { ApiError } from "@/lib/api-error";
import css from "./daily-work.module.css";

type Props = {
  item: DailyWorkItem;
  timezone: string;
  onUpdated: (item: DailyWorkItem) => void;
};

const HOUR = 3_600_000;
/** Relative choices, so no time-zone arithmetic is needed; the last stays inside the 3-day limit. */
export const SNOOZE_CHOICES: Array<{ label: string; ms: number }> = [
  { label: "1 hour", ms: HOUR },
  { label: "4 hours", ms: 4 * HOUR },
  { label: "1 day", ms: 24 * HOUR },
  { label: "3 days", ms: 72 * HOUR - 60_000 },
];

const CANNOT_SNOOZE: Record<string, string> = {
  blocked: "Blocked tasks can't be snoozed.",
  overdue: "Overdue tasks can't be snoozed.",
  recovery: "Recovery work can't be snoozed.",
};

function errorText(err: unknown): string {
  if (err instanceof ApiError) {
    const reason = (err.body as { reason?: string } | null)?.reason;
    if (err.code === "cannot_snooze" && reason && CANNOT_SNOOZE[reason]) return CANNOT_SNOOZE[reason];
    return err.message;
  }
  return "Could not change the snooze. Try again.";
}

function formatUntil(iso: string, timezone: string): string {
  return new Date(iso).toLocaleString(DISPLAY_LOCALE, {
    timeZone: timezone,
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

/**
 * Snooze (W11 #145, decision 7 Dec 2026): hide this task from my own list for a while, at most
 * 3 days. Nobody else's list changes, and blocked, overdue and recovery tasks can't be snoozed.
 */
export function DailyWorkSnoozePanel({ item, timezone, onUpdated }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setError(null), [item.id]);

  async function send(method: "PUT" | "DELETE", ms?: number) {
    setBusy(true);
    setError(null);
    try {
      const next = await apiJson<DailyWorkItem>(
        `/dashboard/work/${encodeURIComponent(item.id)}/snooze`,
        method === "PUT"
          ? {
              method,
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ until: new Date(Date.now() + (ms ?? HOUR)).toISOString() }),
            }
          : { method },
      );
      onUpdated(next);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (item.snoozedUntil) {
    return (
      <section className={css.assignPanel} aria-label="Snooze">
        <p className={css.note}>
          Snoozed until {formatUntil(item.snoozedUntil, timezone)}. Only your list hides it.
        </p>
        <button type="button" className={css.taskAction} disabled={busy} onClick={() => send("DELETE")}>
          Bring back now
        </button>
        {error ? <p className={css.note} role="alert">{error}</p> : null}
      </section>
    );
  }

  if (!canSnoozeDailyWorkItem(item)) {
    return (
      <section className={css.assignPanel} aria-label="Snooze">
        <p className={css.note}>
          {item.blocked ? CANNOT_SNOOZE.blocked : item.overdue ? CANNOT_SNOOZE.overdue : CANNOT_SNOOZE.recovery}
        </p>
      </section>
    );
  }

  return (
    <section className={css.assignPanel} aria-label="Snooze">
      <span className={css.eyebrow}>Snooze for me</span>
      <div className={css.filters} role="group" aria-label="Snooze for">
        {SNOOZE_CHOICES.map((choice) => (
          <button
            type="button"
            key={choice.label}
            disabled={busy}
            onClick={() => send("PUT", choice.ms)}
          >
            {choice.label}
          </button>
        ))}
      </div>
      {error ? <p className={css.note} role="alert">{error}</p> : null}
    </section>
  );
}
