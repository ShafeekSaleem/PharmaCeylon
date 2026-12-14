"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { FirstStep, FirstStepsView } from "@pharmaceylon/shared";
import { IconCheck } from "@/components/icons";
import { apiJson } from "@/lib/auth-client";
import css from "./first-steps-card.module.css";

type Response = { steps: FirstStepsView | null };

const post = (path: string, body: unknown) =>
  apiJson<Response>(`/setup/first-steps/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

/** OB1 B5: a short first-steps list for everyone but the owner, on their dashboard until done
 * or hidden. Owners get nothing here; Get started is theirs. */
export function FirstStepsCard() {
  const [view, setView] = useState<FirstStepsView | null>(null);

  useEffect(() => {
    let live = true;
    void apiJson<Response>("/setup/first-steps")
      .then((res) => {
        if (live) setView(res.steps);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  if (!view || view.hidden || view.complete) return null;

  function opened(step: FirstStep) {
    if (step.seenCounts && step.state !== "done")
      void post("seen", { key: step.key }).catch(() => undefined);
  }

  async function hide() {
    try {
      setView((await post("hidden", { hidden: true })).steps);
    } catch {
      setView(null);
    }
  }

  const headingId = "first-steps-title";
  return (
    <section className={css.card} aria-labelledby={headingId}>
      <div className={css.head}>
        <span className={css.role}>{view.roleLabel}</span>
        <span className={css.where}>{view.where}</span>
        <span className={css.spacer} />
        <button type="button" className={css.hide} onClick={() => void hide()}>
          Hide
        </button>
      </div>
      <h2 id={headingId}>{view.title}</h2>
      <ol className={css.steps}>
        {view.steps.map((step, index) => (
          <li key={step.key}>
            <span
              className={
                step.state === "done"
                  ? css.dotDone
                  : step.state === "now"
                    ? css.dotNow
                    : css.dot
              }
              aria-label={
                step.state === "done"
                  ? "Done"
                  : step.state === "now"
                    ? "Next"
                    : "To do"
              }
            >
              {step.state === "done" ? (
                <IconCheck size={14} aria-hidden="true" />
              ) : (
                index + 1
              )}
            </span>
            <span className={css.text}>
              <b>{step.title}</b>
              <small>{step.detail}</small>
            </span>
            {step.action && step.state !== "done" ? (
              <Link
                href={step.action.href}
                className={css.action}
                onClick={() => opened(step)}
              >
                {step.action.label}
              </Link>
            ) : null}
          </li>
        ))}
      </ol>
      <p className={css.foot}>{view.footnote}</p>
    </section>
  );
}
