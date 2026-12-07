import type {
  CounterJournalSyncStatus,
  CounterJournalSyncView,
  TerminalCounterView,
} from "@pharmaceylon/shared";
import { QUIET_AFTER_MS } from "../../settings/counters/counter-status";
import type { ShiftCashRow } from "../../reports/lib/types";

/**
 * W9 #71: one counter's state on the dashboard, read only from what the server holds: the
 * computer's check-ins (W6 #68) and its offline journal (P5 #51). The server never sees what a
 * counter still holds, so every figure here is "as of its last sync".
 */
export type CounterHealth =
  | "online"
  | "quiet"
  | "idle"
  | "syncing"
  | "sync_stopped"
  | "key_revoked"
  | "no_computer";

export const COUNTER_HEALTH_LABEL: Record<CounterHealth, string> = {
  online: "Online",
  quiet: "Not heard from",
  idle: "Nobody signed in",
  syncing: "Syncing",
  sync_stopped: "Sync stopped",
  key_revoked: "Key revoked",
  no_computer: "No computer",
};

/** Whether the state needs someone to look at it; drawn as a warning. */
export const COUNTER_HEALTH_WARN: ReadonlySet<CounterHealth> = new Set([
  "quiet",
  "sync_stopped",
  "key_revoked",
]);

export type CounterStatusRow = Readonly<{
  registerId: string;
  label: string;
  health: CounterHealth;
  /** When the server last heard from it: a journal upload or a check-in, whichever is newer. */
  lastSyncAt: number | null;
  /** Offline sales from it whose stock waits on an open stock case. */
  openStockCases: number;
  /** Why a stopped journal stopped, for the tooltip. */
  detail: string | null;
}>;

function newest(...times: Array<number | null | undefined>): number | null {
  const known = times.filter((t): t is number => typeof t === "number");
  return known.length ? Math.max(...known) : null;
}

export function counterHealth(
  counter: TerminalCounterView,
  journal: CounterJournalSyncView | undefined,
  now: number,
): CounterHealth {
  const terminal = counter.terminal;
  if (!terminal) return "no_computer";
  if (!terminal.enrollmentId) return terminal.revokedKey ? "key_revoked" : "no_computer";
  if (journal?.stoppedAt) {
    // A held entry waits on something the counter will send (an earlier entry, a sign-in); a
    // rejected or conflicting one needs a person.
    return journal.stoppedAt.outcome === "held" ? "syncing" : "sync_stopped";
  }
  const seen = terminal.lastSeenAt;
  if (terminal.hasOpenSession) {
    if (seen !== null && now - seen < QUIET_AFTER_MS) return "online";
    // Signed in but silent: offline, asleep or switched off. Nothing to say if it never checked in
    // (an older app version doesn't).
    return seen === null ? "idle" : "quiet";
  }
  return "idle";
}

export function counterStatusRows(
  counters: readonly TerminalCounterView[],
  journals: CounterJournalSyncStatus | null,
  now: number = Date.now(),
): CounterStatusRow[] {
  const byEnrollment = new Map(
    (journals?.enrollments ?? []).map((j) => [j.enrollmentId, j] as const),
  );
  return counters
    .filter((c) => c.isActive)
    .map((counter) => {
      const enrollmentId = counter.terminal?.enrollmentId ?? null;
      const journal = enrollmentId ? byEnrollment.get(enrollmentId) : undefined;
      return {
        registerId: counter.registerId,
        label: counter.label,
        health: counterHealth(counter, journal, now),
        lastSyncAt: newest(
          journal?.lastReceivedAt,
          journal?.head?.acceptedAt,
          counter.terminal?.lastSeenAt,
        ),
        openStockCases: journal?.openStockCases ?? 0,
        detail: journal?.stoppedAt
          ? `Entry ${journal.stoppedAt.sequence} ${journal.stoppedAt.outcome} (${journal.stoppedAt.errorCode})`
          : null,
      };
    });
}

/** Closed shifts whose count differed from expected, newest first, at most `limit`. */
export function shiftVariances(rows: readonly ShiftCashRow[], limit = 5): ShiftCashRow[] {
  return rows
    .filter((r) => r.status === "closed" && (r.varianceMinor ?? 0) !== 0)
    .sort((a, b) => (b.closedAt ?? "").localeCompare(a.closedAt ?? ""))
    .slice(0, limit);
}
