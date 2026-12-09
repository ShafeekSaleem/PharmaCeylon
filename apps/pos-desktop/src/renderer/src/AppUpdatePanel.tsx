import { useEffect, useState } from "react";
import type { AppUpdate } from "../../shared/ipc-contract";
import { relativeTime } from "./format";
import { Icon } from "./Icon";
import styles from "./ThisCounter.module.css";
import ui from "./ui.module.css";
import { cx, ErrorLine, useAction } from "./useAction";

const POLL_MS = 10_000;

/**
 * P7 #53: app updates on This counter. A newer version downloads by itself; installing is chosen
 * here, and waits until nothing is left to reach the server. The main process checks that again
 * and backs up the store before the installer runs.
 */
export function AppUpdatePanel({ active = true }: { active?: boolean }) {
  const [update, setUpdate] = useState<AppUpdate | null>(null);
  const [confirming, setConfirming] = useState(false);
  const { busy, error, run, clear } = useAction();

  useEffect(() => {
    if (!active) return;
    let live = true;
    const load = () =>
      void window.pos
        .getAppUpdate()
        .then((next) => live && setUpdate(next))
        .catch(() => undefined);
    load();
    const timer = setInterval(load, POLL_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [active]);

  if (!update || update.phase === "off") return null;

  const held = update.phase === "ready" && update.holds.length > 0;
  const pill =
    update.phase === "ready" ? (
      <span className={cx(ui.pill, held ? ui.warn : ui.ok, styles.right)}>
        {held ? "Waiting" : `Version ${update.availableVersion} ready`}
      </span>
    ) : update.phase === "downloading" ? (
      <span className={cx(ui.pill, ui.neutral, styles.right)}>Downloading {update.percent ?? 0}%</span>
    ) : update.phase === "installing" ? (
      <span className={cx(ui.pill, ui.neutral, styles.right)}>Installing…</span>
    ) : update.phase === "failed" ? (
      <span className={cx(ui.pill, ui.warn, styles.right)}>Not checked</span>
    ) : (
      <span className={cx(ui.pill, ui.ok, styles.right)}>
        <Icon name="check" />
        Up to date
      </span>
    );

  const install = () =>
    void run(
      () => window.pos.installAppUpdate(),
      () => setUpdate({ ...update, phase: "installing" }),
    );

  return (
    <div className={ui.panel}>
      <div className={cx(ui.ph, styles.ph)}>
        <h2>App updates</h2>
        {pill}
      </div>
      <div className={styles.prB}>
        {update.phase === "ready" && !held && !confirming && (
          <div className={styles.ask}>
            <Icon name="refresh" />
            <div>
              <b>Version {update.availableVersion} is ready to install</b>
              <small>The app closes for about a minute and opens again. Sales and shifts carry on.</small>
            </div>
            <div className={styles.btns}>
              <button
                type="button"
                className={cx(ui.btn, ui.sm, ui.primary)}
                onClick={() => {
                  clear();
                  setConfirming(true);
                }}
              >
                Install and restart
              </button>
            </div>
          </div>
        )}
        {confirming && update.phase === "ready" && (
          <div className={styles.ask}>
            <Icon name="alert-triangle" />
            <div>
              <b>Finish the sale on screen first</b>
              <small>
                A cart that is not paid is lost when the app closes. Windows may ask for an
                administrator&apos;s password.
              </small>
            </div>
            <div className={styles.btns}>
              <button
                type="button"
                className={cx(ui.btn, ui.sm, ui.ghost)}
                onClick={() => setConfirming(false)}
                disabled={busy}
              >
                Not now
              </button>
              <button
                type="button"
                className={cx(ui.btn, ui.sm, ui.primary)}
                onClick={install}
                disabled={busy}
              >
                {busy ? "Backing up…" : "Back up and install"}
              </button>
            </div>
          </div>
        )}
        {held && (
          <div className={cx(ui.note, ui.noteWarn)}>
            <Icon name="alert-triangle" />
            <div>
              Version {update.availableVersion} is downloaded. It installs once everything here has
              reached the server: {update.holds.join(" ")}
            </div>
          </div>
        )}
        <ErrorLine error={error} />
        <div className={styles.footN}>
          This computer runs version {update.currentVersion}.
          {update.lastCheckedAt
            ? ` Last checked ${relativeTime(new Date(update.lastCheckedAt))}.`
            : " Not checked yet."}
          {update.problem ? ` ${update.problem}` : ""}
        </div>
      </div>
    </div>
  );
}
