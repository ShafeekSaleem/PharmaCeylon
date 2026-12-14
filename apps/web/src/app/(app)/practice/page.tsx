"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { formatDayMonth } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { IconCheck } from "@/components/icons";
import { PageHeader } from "@/components/ui";
import { practiceApi, type PracticeView } from "@/lib/practice-api";
import css from "./practice.module.css";
import { THINGS_TO_TRY, insideList, usedByText } from "./practice-model";

/**
 * OB1 D2, the approved "Practice pharmacy" board. A separate workspace with sample stock and
 * customers: staff open it with their own sign-in, try anything, and come back. Owners set it
 * up, reset it and delete it.
 */
export default function PracticePage() {
  const [view, setView] = useState<PracticeView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<
    "create" | "enter" | "delete" | "reset" | null
  >(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const load = useCallback(async () => {
    try {
      setView(await practiceApi.view());
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not load the practice pharmacy.",
      );
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (kind: NonNullable<typeof busy>) => {
    setBusy(kind);
    setError(null);
    try {
      if (kind === "create") setView(await practiceApi.create());
      else if (kind === "enter") await practiceApi.enter();
      else if (kind === "reset") {
        const next = await practiceApi.reset();
        if (next) setView(next);
      } else {
        await practiceApi.remove();
        setConfirmDelete(false);
        await load();
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "That did not work. Try again.",
      );
    } finally {
      setBusy(null);
    }
  };

  const practice = view?.practice ?? null;
  const inside = view?.inPractice ?? false;

  return (
    <div className={css.page}>
      <PageHeader
        title="Practice pharmacy"
        description={`Try anything here: sell, refund, receive a delivery, run a stocktake. Delete it any time; ${
          view?.pharmacyName ?? "your pharmacy"
        } is untouched.`}
        actions={
          practice && !inside ? (
            <button
              type="button"
              className={css.practiceButton}
              onClick={() => act("enter")}
              disabled={busy !== null || practice.status === "seeding"}
            >
              {busy === "enter" ? "Opening…" : "Open practice pharmacy"}
            </button>
          ) : undefined
        }
      />

      {error ? <Alert variant="error">{error}</Alert> : null}

      {!view ? (
        <p className={css.muted}>Loading…</p>
      ) : !practice ? (
        <section className={css.card} aria-label="Set up">
          <h2>Practise before your first real sale</h2>
          <p className={css.muted}>
            A practice pharmacy is a separate workspace with sample products,
            stock, suppliers and customers. Anything done there stays there, and
            your staff open it with their own sign-in.
          </p>
          {view.canManage ? (
            <div className={css.row}>
              <button
                type="button"
                className={css.practiceButton}
                onClick={() => act("create")}
                disabled={busy !== null}
              >
                {busy === "create" ? "Setting up…" : "Set up practice pharmacy"}
              </button>
            </div>
          ) : (
            <p className={css.muted}>
              Ask an owner to set one up from this page.
            </p>
          )}
        </section>
      ) : (
        <>
          {practice.status === "failed" ? (
            <Alert variant="warning">
              The sample data could not all be added.{" "}
              {view.canManage
                ? "Reset it to try again."
                : "Ask an owner to reset it."}
            </Alert>
          ) : null}
          <div className={css.grid}>
            <section className={css.card} aria-label="Inside">
              <h2>What is inside</h2>
              <ul className={css.inside}>
                {insideList(practice).map((line) => (
                  <li key={line}>
                    <span className={css.tick} aria-hidden>
                      <IconCheck size={16} />
                    </span>
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </section>
            <section className={css.card} aria-label="Counter">
              <h2>Practise at a counter</h2>
              <p className={css.muted}>
                Enroll any computer as a practice counter. Its sales go only to
                this practice pharmacy, never to your real one.
              </p>
              {inside ? (
                <div className={css.row}>
                  <Link
                    href="/settings/counters"
                    className={css.secondaryButton}
                  >
                    Make a counter code
                  </Link>
                </div>
              ) : (
                <p className={css.note}>
                  Open the practice pharmacy first, then make a counter code in
                  it.
                </p>
              )}
            </section>
            <section className={css.card} aria-label="Try">
              <h2>Things to try</h2>
              <ol className={css.try}>
                {THINGS_TO_TRY.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ol>
            </section>
          </div>
          <section className={`${css.card} ${css.manage}`} aria-label="Manage">
            <span className={css.manageText}>
              Practice pharmacy created {formatDayMonth(practice.createdAt)}
              {practice.createdByName
                ? ` by ${practice.createdByName}`
                : ""} · {usedByText(practice.usedBy)}
            </span>
            {view.canManage && !inside ? (
              <button
                type="button"
                className={css.secondaryButton}
                onClick={() => act("reset")}
                disabled={busy !== null}
              >
                {busy === "reset" ? "Resetting…" : "Reset sample data"}
              </button>
            ) : null}
            {view.canManage && confirmDelete ? (
              <>
                <span className={css.ask}>Delete it for everyone?</span>
                <button
                  type="button"
                  className={css.secondaryButton}
                  onClick={() => setConfirmDelete(false)}
                >
                  Keep it
                </button>
                <button
                  type="button"
                  className={css.dangerButton}
                  onClick={() => act("delete")}
                  disabled={busy !== null}
                >
                  {busy === "delete" ? "Deleting…" : "Yes, delete"}
                </button>
              </>
            ) : view.canManage ? (
              <button
                type="button"
                className={css.dangerButton}
                onClick={() => setConfirmDelete(true)}
              >
                Delete practice pharmacy
              </button>
            ) : null}
          </section>
        </>
      )}
    </div>
  );
}
