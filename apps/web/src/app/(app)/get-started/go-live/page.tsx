"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { formatDisplayDate } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { IconCheck } from "@/components/icons";
import { PageHeader } from "@/components/ui";
import { notifyPosRolloutChanged } from "@/lib/branch-rollout";
import { useAuth } from "@/lib/use-auth";
import css from "./go-live.module.css";
import {
  goLiveApi,
  passedText,
  rowAction,
  type GoLiveCheckRow,
  type GoLiveReport,
} from "./go-live-api";

/**
 * OB1 D3, the approved "Go-live check" board. Every row is read from the system when the page
 * opens or the check is run again; nothing is ticked by hand. "Must pass" rows block the
 * switch, "Good to have" rows never do.
 */
export default function GoLivePage() {
  const { branchId } = useAuth();
  const [report, setReport] = useState<GoLiveReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [switching, setSwitching] = useState(false);

  const check = useCallback(async () => {
    setChecking(true);
    setError(null);
    try {
      setReport(await goLiveApi.report());
    } catch (err) {
      setError(err instanceof Error ? err.message : "The check could not run.");
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    if (branchId) void check();
  }, [branchId, check]);

  const switchLive = async () => {
    setSwitching(true);
    setError(null);
    try {
      setReport(await goLiveApi.goLive());
      notifyPosRolloutChanged();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "The branch could not go live.",
      );
      void check();
    } finally {
      setSwitching(false);
    }
  };

  const name = report?.branch.name ?? "this branch";
  const live = report && report.state !== "not_live";

  return (
    <div className={css.page}>
      <PageHeader
        title={`Go-live check · ${name}`}
        description="Everything below is read from the system now, not ticked by hand"
        actions={
          <button
            type="button"
            className={css.secondaryButton}
            onClick={() => void check()}
            disabled={checking}
          >
            {checking ? "Checking…" : "Run the check again"}
          </button>
        }
      />

      {error ? <Alert variant="error">{error}</Alert> : null}

      {!report ? (
        <p className={css.muted}>{checking ? "Checking…" : ""}</p>
      ) : (
        <div className={css.layout}>
          <div className={css.main}>
            <CheckCard
              title="Must pass"
              note={passedText(report.mustPass)}
              rows={report.mustPass}
            />
            <CheckCard
              title="Good to have"
              note="Will not stop you going live"
              rows={report.goodToHave}
            />
          </div>
          <aside className={css.side}>
            <section className={css.card} aria-label="Go live">
              <div className={css.sideBody}>
                {live ? (
                  <>
                    <p className={`${css.eyebrow} ${css.eyebrowOk}`}>Live</p>
                    <h2>{name} is selling for real</h2>
                    <p className={css.muted}>
                      {report.liveSince
                        ? `Live since ${formatDisplayDate(report.liveSince)}. `
                        : ""}
                      Its counters sell for real; practice data stays in the
                      practice pharmacy.
                    </p>
                    <Link href="/dashboard" className={css.primaryButton}>
                      Go to the dashboard
                    </Link>
                  </>
                ) : (
                  <>
                    <p
                      className={`${css.eyebrow} ${
                        report.canGoLive ? css.eyebrowOk : css.eyebrowLate
                      }`}
                    >
                      {report.canGoLive ? "Ready to go live" : "Not ready yet"}
                    </p>
                    <h2>Start real sales at {name}</h2>
                    <p className={css.muted}>
                      Every counter at {name} switches from setup to real
                      selling at once. Practice data stays in the practice
                      pharmacy. Owners and managers get a notification.
                    </p>
                    <button
                      type="button"
                      className={`${css.primaryButton} ${css.big}`}
                      disabled={!report.canGoLive || switching}
                      onClick={() => void switchLive()}
                    >
                      {switching ? "Switching…" : `Switch ${name} live`}
                    </button>
                  </>
                )}
                <p className={css.small}>
                  Something wrong after? Settings › Desktop POS can pause a
                  branch back to setup. Only owners can do either, and both are
                  in the audit log.
                </p>
              </div>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}

function CheckCard(props: {
  title: string;
  note: string;
  rows: GoLiveCheckRow[];
}) {
  return (
    <section className={css.card} aria-label={props.title}>
      <div className={css.cardHead}>
        <h2>{props.title}</h2>
        <p>{props.note}</p>
      </div>
      <ol className={css.rows}>
        {props.rows.map((row) => {
          const action = rowAction(row);
          return (
            <li key={row.key} className={css.row}>
              <span
                className={`${css.dot} ${
                  row.status === "passed"
                    ? css.dotOk
                    : row.status === "warn"
                      ? css.dotWarn
                      : css.dotLate
                }`}
                aria-label={
                  row.status === "passed"
                    ? "Passed"
                    : row.status === "warn"
                      ? "Worth a look"
                      : "Not yet"
                }
              >
                {row.status === "passed" ? <IconCheck size={14} /> : "!"}
              </span>
              <div className={css.rowText}>
                <b>{row.label}</b>
                <span>{row.detail}</span>
              </div>
              {action && row.href ? (
                <Link href={row.href} className={css.rowLink}>
                  {action}
                </Link>
              ) : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
