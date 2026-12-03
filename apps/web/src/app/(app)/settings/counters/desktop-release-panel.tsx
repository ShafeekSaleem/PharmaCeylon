"use client";

import type {
  DesktopReleaseView,
  TerminalCounterView,
} from "@pharmaceylon/shared";
import { formatDisplayDate } from "@pharmaceylon/shared";
import { compareVersions } from "./counter-status";
import css from "./counters.module.css";

/** Counters in use whose computer last reported a version older than the published one. */
export function behindRelease(
  counters: readonly TerminalCounterView[],
  version: string,
): TerminalCounterView[] {
  return counters.filter((counter) => {
    const reported = counter.isActive
      ? (counter.terminal?.appVersion ?? null)
      : null;
    return reported !== null && compareVersions(reported, version) < 0;
  });
}

/**
 * W6 #68: where to get PharmaCeylon POS for Windows. P7 publishes the signed installer and the
 * server's configuration names it; until then this says so instead of offering a made-up link.
 */
export function DesktopReleasePanel({
  view,
  failed,
  counters,
}: {
  view: DesktopReleaseView | null;
  failed: boolean;
  counters: readonly TerminalCounterView[];
}) {
  const release = view?.release ?? null;
  const behind = release ? behindRelease(counters, release.version) : [];
  return (
    <section
      className={css.offlinePanel}
      aria-labelledby="desktop-release-title"
    >
      <h3 id="desktop-release-title" className={css.offlineTitle}>
        PharmaCeylon POS for Windows
      </h3>
      {failed ? (
        <p className={css.muted}>
          Couldn&apos;t check for the installer. Reload to try again.
        </p>
      ) : view === null ? (
        <p className={css.muted}>Checking…</p>
      ) : !release ? (
        <p>
          The installer isn&apos;t published here yet. Ask your PharmaCeylon
          contact for it; once it is published, the download appears here.
        </p>
      ) : (
        <>
          <p>
            Version <strong>{release.version}</strong>
            {release.publishedAt
              ? `, published ${formatDisplayDate(release.publishedAt)}`
              : ""}
            . Install it on each computer that will be a counter, then enrol it
            from its card here.
          </p>
          <div className={css.releaseLinks}>
            <a
              className={css.downloadLink}
              href={release.downloadUrl}
              rel="noopener noreferrer"
            >
              Download installer
            </a>
            {release.releaseNotesUrl ? (
              <a
                href={release.releaseNotesUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                What&apos;s new in {release.version}
              </a>
            ) : null}
          </div>
          {release.sha256 ? (
            <p className={css.muted}>
              Copying it by USB? Its SHA-256 is{" "}
              <code className={css.checksum}>{release.sha256}</code>
            </p>
          ) : null}
          {behind.length ? (
            <p role="note">
              {behind.length === 1
                ? "One counter here runs"
                : `${behind.length} counters here run`}{" "}
              an older version:{" "}
              {behind
                .map((c) => `${c.label} (${c.terminal!.appVersion})`)
                .join(", ")}
              . Install {release.version} on{" "}
              {behind.length === 1 ? "it" : "them"}.
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}
