"use client";

import Link from "next/link";
import type {
  CounterJournalSyncStatus,
  TerminalCounterView,
  TerminalEnrollmentCodeView,
} from "@pharmaceylon/shared";
import { formatDisplayDate, formatDisplayTime } from "@pharmaceylon/shared";
import { IconAlertTriangle, IconMonitor } from "@/components/icons";
import { ModalButton, StatusBadge } from "@/components/ui";
import { RowMenu, type RowMenuAction } from "@/components/ui/row-menu";
import { CounterOfflineSales } from "./offline-sync";
import { compareVersions, lastHeardText, openShiftText, quietWarning } from "./counter-status";
import { branchTime } from "@/lib/branch-time";
import css from "./counters.module.css";

export type CounterCardAction =
  | "issue-code"
  | "rename"
  | "stop"
  | "reactivate"
  | "delete"
  | "report-lost"
  | "retire"
  | "make-offline";

/** Why a counter cannot be stopped yet, in words for staff; null when it can. */
export function stopBlocker(counter: TerminalCounterView): string | null {
  if (counter.terminal) return "A computer is still set up here. Retire it first.";
  if (counter.hasOpenShift) return "A shift is still open here. Close it first.";
  return null;
}

/** Why a counter cannot be deleted; null when it has never been used. */
export const deleteBlocker = (counter: TerminalCounterView): string | null =>
  counter.hasHistory ? "Used before, so its records are kept. Stop using it instead." : null;

/** The counter's state in plain words. Only what the counters API reports is claimed. */
export function counterState(counter: TerminalCounterView): {
  status: string;
  label: string;
  variant: "success" | "warning" | "muted";
} {
  if (!counter.isActive) return { status: "retired", label: "Retired", variant: "muted" };
  if (!counter.terminal) return { status: "empty", label: "No computer yet", variant: "muted" };
  if (!counter.terminal.enrollmentId)
    return { status: "revoked", label: "Key revoked", variant: "warning" };
  return { status: "in_use", label: "In use", variant: "success" };
}

/**
 * One counter at the branch: what it is, the one thing to do next, the rest in a menu, and the
 * computer's lost/retire actions in a quieter row of their own (UI1 #205).
 */
export function CounterCard({
  counter,
  code,
  journal,
  journalFailed,
  similarTo,
  newestVersion = null,
  timeZone,
  offline = null,
  revokingCode,
  onAction,
  onRevokeCode,
}: {
  counter: TerminalCounterView;
  /** An enrolment code still waiting to be used for this counter. */
  code: TerminalEnrollmentCodeView | undefined;
  journal: CounterJournalSyncStatus | null;
  journalFailed: boolean;
  /** Another counter whose name staff could mistake for this one's. */
  similarTo: string | null;
  /** The newest app version any counter in use at the branch reports, to flag an older one. */
  newestVersion?: string | null;
  /** The branch's own timezone, which every time on the card is read in. */
  timeZone: string;
  /**
   * W6 #68 Phase C: its part in offline selling, and whether this person may choose it as the
   * offline counter (`blocker` says why not, when the menu item is shown disabled).
   */
  offline?: {
    role: "offline_counter" | "waiting" | null;
    canChoose: boolean;
    blocker: string | null;
  } | null;
  revokingCode: boolean;
  onAction: (action: CounterCardAction) => void;
  onRevokeCode: (codeId: string) => void;
}) {
  const state = counterState(counter);
  const name = counter.label;
  const titleId = `counter-${counter.registerId}-title`;
  const terminal = counter.terminal;
  const needsComputer = counter.isActive && !terminal;
  const quiet = counter.isActive ? quietWarning(counter) : null;

  const primary = !counter.isActive
    ? { label: "Use again", action: "reactivate" as const }
    : needsComputer
      ? { label: "Get enrolment code", action: "issue-code" as const }
      : { label: "Rename", action: "rename" as const };

  const stop = stopBlocker(counter);
  const del = deleteBlocker(counter);
  const menu: RowMenuAction[] = [];
  if (primary.action !== "rename")
    menu.push({ label: "Rename", onClick: () => onAction("rename") });
  if (counter.isActive)
    menu.push({
      label: "Stop using",
      disabled: stop !== null,
      hint: stop ?? undefined,
      onClick: () => onAction("stop"),
    });
  if (offline?.canChoose && counter.isActive && offline.role !== "offline_counter")
    menu.push({
      label: "Make this the offline counter",
      disabled: offline.blocker !== null,
      hint: offline.blocker ?? undefined,
      onClick: () => onAction("make-offline"),
    });
  menu.push({
    label: "Delete",
    danger: true,
    disabled: del !== null,
    hint: del ?? undefined,
    onClick: () => onAction("delete"),
  });

  return (
    <section
      className={`${css.counterCard}${counter.isActive ? "" : ` ${css.counterCardRetired}`}`}
      aria-labelledby={titleId}
    >
      <div className={css.head}>
        <span className={css.iconTile} aria-hidden="true">
          <IconMonitor size={18} />
        </span>
        <div className={css.identity}>
          <div className={css.nameRow}>
            <h3 id={titleId} className={css.name}>
              {name}
            </h3>
            <StatusBadge status={state.status} label={state.label} variant={state.variant} />
            {offline?.role === "offline_counter" ? (
              <StatusBadge status="offline_counter" label="Offline counter" variant="info" />
            ) : offline?.role === "waiting" ? (
              <StatusBadge
                status="waiting"
                label="Waiting for activation at the counter"
                variant="warning"
              />
            ) : null}
          </div>
          <p className={css.computer}>
            {terminal
              ? `${terminal.label}${
                  terminal.enrolledAt ? ` · enrolled ${formatDisplayDate(terminal.enrolledAt)}` : ""
                }`
              : code
                ? "Enrolment code issued"
                : "No computer enrolled"}
          </p>
        </div>
        <div className={css.actions}>
          <ModalButton
            variant={primary.action === "rename" ? "secondary" : "primary"}
            onClick={() => onAction(primary.action)}
          >
            {primary.label}
          </ModalButton>
          <RowMenu label={name} actions={menu} />
        </div>
      </div>

      {similarTo ? (
        <p className={css.similar} role="note">
          <IconAlertTriangle size={14} aria-hidden="true" />
          The name is close to &ldquo;{similarTo}&rdquo;. Rename it so staff can tell them apart.
        </p>
      ) : null}

      {quiet ? (
        <p className={css.similar} role="note">
          <IconAlertTriangle size={14} aria-hidden="true" />
          {quiet}
        </p>
      ) : null}

      {needsComputer ? (
        <div className={css.steps}>
          <ol>
            <li>Get a code here. It works once, on one computer, before it expires.</li>
            <li>
              Open PharmaCeylon POS on the new computer and enter it. A manager can instead sign in
              there and choose this counter.
            </li>
            <li>Each person who sells there signs in once while it is online.</li>
          </ol>
          {code ? (
            <div className={css.codeRow}>
              <span>Code waiting, expires {formatDisplayTime(code.expiresAt)}</span>
              <ModalButton
                variant="secondary"
                onClick={() => onRevokeCode(code.codeId)}
                loading={revokingCode}
                aria-label={`Revoke the waiting code for ${name}`}
              >
                Revoke code
              </ModalButton>
            </div>
          ) : null}
        </div>
      ) : (
        <dl className={css.facts}>
          <div className={css.fact}>
            <dt>Last heard from</dt>
            <dd>
              <LastHeard counter={counter} timeZone={timeZone} />
            </dd>
          </div>
          <div className={css.fact}>
            <dt>App version</dt>
            <dd>
              <AppVersion counter={counter} newest={newestVersion} />
            </dd>
          </div>
          <div className={css.fact}>
            <dt>Offline sales received</dt>
            <dd>
              <CounterOfflineSales
                counter={counter}
                journal={journal?.enrollments ?? null}
                timeZone={timeZone}
                failed={journalFailed}
                brief
              />
            </dd>
          </div>
          <div className={css.fact}>
            <dt>Open shift</dt>
            <dd>{openShiftText(counter, timeZone) ?? "None"}</dd>
          </div>
        </dl>
      )}

      {terminal?.revokedKey && !terminal.enrollmentId ? (
        <LostKey revoked={terminal.revokedKey} timeZone={timeZone} />
      ) : null}

      {terminal ? (
        <div className={css.quietRow}>
          <span>Computer lost, stolen or being replaced?</span>
          <span className={css.quietActions}>
            {terminal.enrollmentId ? (
              <button type="button" className={css.linkBtn} onClick={() => onAction("report-lost")}>
                Report lost
              </button>
            ) : null}
            <button
              type="button"
              className={`${css.linkBtn} ${css.linkDanger}`}
              onClick={() => onAction("retire")}
            >
              Retire this computer
            </button>
          </span>
        </div>
      ) : null}
    </section>
  );
}

/**
 * W6 #68 Phase B: when the computer last checked in. It does so about once a minute while
 * someone is signed in there online, so an older time can simply mean nobody is signed in.
 */
function LastHeard({ counter, timeZone }: { counter: TerminalCounterView; timeZone: string }) {
  const terminal = counter.terminal;
  if (!terminal?.enrollmentId) return <span className={css.muted}>—</span>;
  if (terminal.lastSeenAt === null)
    return (
      <span className={css.muted} title="It checks in while someone is signed in there.">
        Not yet
      </span>
    );
  return <>{lastHeardText(terminal.lastSeenAt, timeZone)}</>;
}

/** The PharmaCeylon POS version it last reported, flagged when another counter here is newer. */
function AppVersion({
  counter,
  newest,
}: {
  counter: TerminalCounterView;
  newest: string | null;
}) {
  const version = counter.terminal?.appVersion ?? null;
  if (!counter.terminal?.enrollmentId || version === null)
    return <span className={css.muted}>—</span>;
  const behind = newest !== null && compareVersions(version, newest) < 0;
  return (
    <>
      {version}
      {behind ? <span className={css.muted}> · older than {newest}</span> : null}
    </>
  );
}

/**
 * W6 #68 lost-device reporting: what happened to the computer's key, and what a lost offline
 * counter can still do. The server can't reach a lost computer, so an offline permission it holds
 * runs until it expires; saying so is the point of this block.
 */
function LostKey({
  revoked,
  timeZone,
}: {
  revoked: NonNullable<NonNullable<TerminalCounterView["terminal"]>["revokedKey"]>;
  timeZone: string;
}) {
  return (
    <div className={css.lostKey} role="note" aria-label="Key revoked">
      <p>
        Key revoked {branchTime(revoked.revokedAt, timeZone)}
        {revoked.revokedByName ? ` by ${revoked.revokedByName}` : ""}
        {revoked.reason ? <>: &ldquo;{revoked.reason}&rdquo;</> : "."}
      </p>
      {revoked.offlineGrantExpiresAt !== null ? (
        <p className={css.lostWarning}>
          <IconAlertTriangle size={14} aria-hidden="true" />
          <span>
            If it is still running, it may keep selling offline until{" "}
            {branchTime(revoked.offlineGrantExpiresAt, timeZone)}: the server can&apos;t reach it
            to stop it sooner. Its offline sales are reviewed under{" "}
            <Link href="/settings/offline-selling">Offline selling</Link>.
          </span>
        </p>
      ) : null}
      <p className={css.muted}>
        Retire it to free the counter for a replacement, or enroll it again if it turns up.
      </p>
    </div>
  );
}
