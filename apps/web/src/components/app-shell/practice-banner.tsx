"use client";

import { useEffect, useState } from "react";
import { practiceApi, type PracticeView } from "@/lib/practice-api";
import css from "./practice-banner.module.css";

/**
 * OB1 D2, the approved practice board: a purple bar on every page while the practice pharmacy
 * is open, so nobody mistakes sample sales for real ones. Owners can reset the sample data
 * from here; everyone can go back to the real pharmacy.
 */
export function PracticeBanner() {
  const [view, setView] = useState<PracticeView | null>(null);
  const [busy, setBusy] = useState<"reset" | "leave" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    let live = true;
    practiceApi
      .view()
      .then((v) => live && setView(v))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  const run = async (kind: "reset" | "leave") => {
    setConfirming(false);
    setBusy(kind);
    setError(null);
    try {
      if (kind === "reset") await practiceApi.reset();
      else await practiceApi.leave();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "That did not work. Try again.",
      );
      setBusy(null);
    }
  };

  const pharmacy = view?.pharmacyName ?? "your pharmacy";
  return (
    <div className={css.banner} role="status" aria-label="Practice pharmacy">
      <span className={css.icon} aria-hidden>
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
        >
          <path d="M4 19V5l8 4 8-4v14l-8-4z" />
        </svg>
      </span>
      <b className={css.title}>Practice pharmacy</b>
      <span className={css.message}>
        Nothing here is real. Sales, stock and customers are sample data and
        never reach {pharmacy}&rsquo;s records.
        {error && <span className={css.error}> {error}</span>}
      </span>
      {view?.canManage && confirming && (
        <>
          <span className={css.ask}>
            Clear everything done here and start again?
          </span>
          <button
            type="button"
            className={css.secondary}
            onClick={() => setConfirming(false)}
          >
            Keep it
          </button>
          <button
            type="button"
            className={css.secondary}
            onClick={() => run("reset")}
          >
            Yes, reset
          </button>
        </>
      )}
      {view?.canManage && !confirming && (
        <button
          type="button"
          className={css.secondary}
          onClick={() => setConfirming(true)}
          disabled={busy !== null}
        >
          {busy === "reset" ? "Resetting…" : "Reset sample data"}
        </button>
      )}
      <button
        type="button"
        className={css.primary}
        onClick={() => run("leave")}
        disabled={busy !== null}
      >
        {busy === "leave" ? "Going back…" : "Back to my pharmacy"}
      </button>
    </div>
  );
}
