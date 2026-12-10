import {
  MAX_SNAPSHOT_AGE_AT_OUTAGE_MS,
  TERMINAL_CHECK_IN_INTERVAL_MS,
  type CounterAlertType,
  type CounterJournalSyncView,
} from "@pharmaceylon/shared";

/** Signed in yet silent this long: the same "not heard from" line the Counters page draws. */
export const COUNTER_QUIET_AFTER_MS = 10 * TERMINAL_CHECK_IN_INTERVAL_MS;
/** How long before an offline permission ends that it is worth a manager's attention. */
export const PERMISSION_EXPIRING_NOTICE_MS = 2 * 3_600_000;

/** One current counter computer (key not revoked, computer not retired) at the branch. */
export type TelemetryCounter = Readonly<{
  enrollmentId: string;
  label: string;
  /** Someone is signed in there now (an open counter session). */
  signedIn: boolean;
  /** Its last check-in; null when it never checked in (older app versions don't). */
  lastSeenAt: number | null;
}>;

/** What the server holds about one branch's counters, read in one pass. */
export type CounterTelemetryFacts = Readonly<{
  branchName: string;
  now: number;
  counters: ReadonlyArray<TelemetryCounter>;
  /** Journal state of every current counter (`journalSyncViews`). */
  journals: ReadonlyArray<CounterJournalSyncView>;
  /** The branch's nominated offline counter, when it has one that is still current. */
  offlineCounter: Readonly<{
    enrollmentId: string;
    label: string;
    signedIn: boolean;
    /** The newest issued permission's end; null before the first. */
    grantExpiresAt: number | null;
    /** When its newest stock snapshot was taken; null before the first. */
    snapshotAt: number | null;
  }> | null;
  /** Accepted incident notes no manager has reviewed yet. */
  openIncidentNotes: number;
  /** #365: the owner's trigger points from Settings › Counter alerts; the defaults when absent. */
  thresholds?: Readonly<{ quietAfterMs: number; permissionNoticeMs: number }>;
}>;

export type CounterTelemetryAlert = Readonly<{
  type: CounterAlertType;
  /** Stable for one condition, so a repeat scan updates the row and a cleared one resolves it. */
  key: string;
  severity: "info" | "warning" | "critical";
  title: string;
  message: string;
  actionLabel: string;
  actionHref: string;
  /** The enrollment it is about; null for a branch-wide count (the branch stands in). */
  entityId: string | null;
}>;

const minutes = (ms: number) => Math.max(1, Math.round(ms / 60_000));
const ago = (ms: number) => {
  const m = minutes(ms);
  return m < 90 ? `${m} min` : `${Math.round(m / 60)} h`;
};
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * W9 #71: the W7 counter alert types whose source is counter telemetry, raised from what the
 * server actually holds: check-ins (W6), the offline journal and its stock cases (P5), the
 * offline counter's permission and stock snapshot (P3), and incident notes (P1/P6). Each is a
 * condition, not an event: it stays while true and resolves itself when it stops being true.
 * `device_lost`, `fallback_changed` and `pin_switched_off` are raised where they happen.
 */
export function counterTelemetryAlerts(facts: CounterTelemetryFacts): CounterTelemetryAlert[] {
  const { now, branchName } = facts;
  const quietAfterMs = facts.thresholds?.quietAfterMs ?? COUNTER_QUIET_AFTER_MS;
  const permissionNoticeMs = facts.thresholds?.permissionNoticeMs ?? PERMISSION_EXPIRING_NOTICE_MS;
  const alerts: CounterTelemetryAlert[] = [];

  for (const counter of facts.counters) {
    if (!counter.signedIn || counter.lastSeenAt === null) continue;
    const silent = now - counter.lastSeenAt;
    if (silent < quietAfterMs) continue;
    alerts.push({
      type: "counter_offline",
      key: `offline:${counter.enrollmentId}`,
      severity: "warning",
      title: `${counter.label} at "${branchName}" has gone quiet`,
      message: `Someone is signed in there, but it hasn't checked in for ${ago(silent)}. It may be offline, asleep or switched off.`,
      actionLabel: "Open counters",
      actionHref: "/settings/counters",
      entityId: counter.enrollmentId,
    });
  }

  for (const journal of facts.journals) {
    const stopped = journal.stoppedAt;
    if (!journal.current || !stopped || stopped.outcome === "held") continue;
    alerts.push({
      type: "sync_failed",
      key: `sync:${journal.enrollmentId}:${stopped.sequence}`,
      severity: "critical",
      title: `${journal.terminalLabel} at "${branchName}" stopped syncing`,
      message:
        stopped.outcome === "conflict"
          ? `Entry ${stopped.sequence} conflicts with what the server holds; nothing after it uploads until the journal is recovered.`
          : `Entry ${stopped.sequence} was refused (${stopped.errorCode || "no reason given"}); nothing after it uploads until it is reviewed.`,
      actionLabel: stopped.outcome === "conflict" ? "Open counters" : "Review entry",
      actionHref:
        stopped.outcome === "conflict" ? "/settings/counters" : "/inventory/offline-records",
      entityId: journal.enrollmentId,
    });
  }

  const openCases = facts.journals.reduce((sum, j) => sum + j.openStockCases, 0);
  if (openCases > 0)
    alerts.push({
      type: "discrepancy_opened",
      key: "stock-cases",
      severity: "warning",
      title: `${plural(openCases, "offline stock case", "offline stock cases")} open at "${branchName}"`,
      message:
        "Offline sales took stock the server didn't have. The batches stay blocked until each case is resolved.",
      actionLabel: "Open stock cases",
      actionHref: "/inventory/stock-cases",
      entityId: null,
    });

  if (facts.openIncidentNotes > 0)
    alerts.push({
      type: "incident_note",
      key: "incident-notes",
      severity: "info",
      title: `${plural(facts.openIncidentNotes, "incident note", "incident notes")} to review at "${branchName}"`,
      message: "Staff recorded notes against offline sales. Review each and close it.",
      actionLabel: "Review notes",
      actionHref: "/sales?view=incident-notes",
      entityId: null,
    });

  const offline = facts.offlineCounter;
  if (offline) {
    const ends = offline.grantExpiresAt;
    // Renewal happens online, so a permission close to its end means the counter isn't renewing.
    // Once it has ended there is nothing to sell offline with: that only matters while someone is
    // signed in there.
    if (ends !== null && (ends > now ? ends - now <= permissionNoticeMs : offline.signedIn))
      alerts.push({
        type: "permission_expiring",
        key: `permission:${offline.enrollmentId}:${ends}`,
        severity: ends > now ? "warning" : "critical",
        title:
          ends > now
            ? `${offline.label}'s offline permission ends in ${ago(ends - now)}`
            : `${offline.label}'s offline permission has ended`,
        message:
          ends > now
            ? `It renews when the counter is online at "${branchName}". If it can't, offline selling stops when it ends.`
            : `It can't sell through an outage at "${branchName}" until it renews online.`,
        actionLabel: "Open counters",
        actionHref: "/settings/counters",
        entityId: offline.enrollmentId,
      });
    // The snapshot refreshes while someone works there; idle overnight is not a problem.
    const age = offline.snapshotAt === null ? null : now - offline.snapshotAt;
    if (offline.signedIn && (age === null || age > MAX_SNAPSHOT_AGE_AT_OUTAGE_MS))
      alerts.push({
        type: "snapshot_stale",
        key: `snapshot:${offline.enrollmentId}`,
        severity: "warning",
        title: `${offline.label}'s stock update is stale`,
        message:
          age === null
            ? `It has no stock snapshot yet, so it can't start selling offline at "${branchName}".`
            : `Its stock was last updated ${ago(age)} ago; older than ${minutes(MAX_SNAPSHOT_AGE_AT_OUTAGE_MS)} min means it can't start selling offline at "${branchName}".`,
        actionLabel: "Open counters",
        actionHref: "/settings/counters",
        entityId: offline.enrollmentId,
      });
  }
  return alerts;
}
