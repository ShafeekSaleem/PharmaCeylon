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
  /** Offline sales the counter held that the server hadn't accepted, as it last reported them.
   * Null when it hasn't reported any (none waiting, or a desktop too old to say). */
  unsyncedSales: Readonly<{ count: number; totalMinor: number; reportedAt: number }> | null;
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
        unsyncedSales:
          counter.terminal?.unsyncedSales && counter.terminal.unsyncedSales.count > 0
            ? counter.terminal.unsyncedSales
            : null,
      };
    });
}

/** The Counters signal as the redesign mockups show it, e.g. "4 of 5 checked in · 1 delayed"
 * (redesign, Dec 2026). A counter is checked in while the server hears from it; a quiet one is
 * delayed, and a stopped sync or revoked key needs a look. */
export function counterSignalFigures(rows: readonly CounterStatusRow[]): {
  checkedIn: number;
  detail: string;
} {
  const checkedIn = rows.filter(
    (row) => row.health === "online" || row.health === "syncing",
  ).length;
  const delayed = rows.filter((row) => row.health === "quiet").length;
  const broken = rows.filter(
    (row) => row.health === "sync_stopped" || row.health === "key_revoked",
  ).length;
  const parts = [`of ${rows.length} checked in`];
  if (delayed) parts.push(`${delayed} delayed`);
  if (broken) parts.push(`${broken} need a look`);
  return { checkedIn, detail: parts.join(" · ") };
}

/** Closed shifts whose count differed from expected, newest first, at most `limit`. */
export function shiftVariances(rows: readonly ShiftCashRow[], limit = 5): ShiftCashRow[] {
  return rows
    .filter((r) => r.status === "closed" && (r.varianceMinor ?? 0) !== 0)
    .sort((a, b) => (b.closedAt ?? "").localeCompare(a.closedAt ?? ""))
    .slice(0, limit);
}

/** Every counter's unsent offline sales added up; null when none reported any. */
export function unsyncedSalesTotal(
  rows: readonly CounterStatusRow[],
): { count: number; totalMinor: number; reportedAt: number } | null {
  const reported = rows.flatMap((r) => (r.unsyncedSales ? [r.unsyncedSales] : []));
  if (reported.length === 0) return null;
  return {
    count: reported.reduce((n, s) => n + s.count, 0),
    totalMinor: reported.reduce((n, s) => n + s.totalMinor, 0),
    // The oldest report is what the sum can be trusted as of.
    reportedAt: Math.min(...reported.map((s) => s.reportedAt)),
  };
}
