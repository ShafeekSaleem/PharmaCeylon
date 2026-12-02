import {
  TERMINAL_CHECK_IN_INTERVAL_MS,
  type TerminalCounterView,
} from "@pharmaceylon/shared";
import { branchTime } from "@/lib/branch-time";

/**
 * W6 #68 Phase B: how long a computer may stay silent while a shift is open on it before the card
 * says so. Ten missed check-ins: long enough that a dropped request or a restart isn't flagged.
 */
export const QUIET_AFTER_MS = 10 * TERMINAL_CHECK_IN_INTERVAL_MS;

const MINUTE = 60_000;

/** "Just now", "12 min ago", or the branch's clock time for anything older than an hour. */
export function lastHeardText(
  at: number,
  timeZone: string,
  now: Date = new Date(),
): string {
  const age = Math.max(0, now.getTime() - at);
  if (age < 2 * MINUTE) return "Just now";
  if (age < 60 * MINUTE) return `${Math.floor(age / MINUTE)} min ago`;
  return branchTime(at, timeZone, now);
}

/** "25 min" or "3 h 10 min": how long a quiet counter has been quiet. */
function duration(ms: number): string {
  const minutes = Math.floor(ms / MINUTE);
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return rest
    ? `${Math.floor(minutes / 60)} h ${rest} min`
    : `${Math.floor(minutes / 60)} h`;
}

/**
 * A shift is open and someone's session is still open there, yet the computer has stopped checking
 * in: it is probably offline or switched off. A check-in needs a signed-in session to carry it, so
 * with nobody signed in silence is expected and nothing is said. Nor for a computer that has never
 * checked in, because one on an older app version never will.
 */
export function quietWarning(
  counter: TerminalCounterView,
  now: Date = new Date(),
): string | null {
  const seen = counter.terminal?.lastSeenAt ?? null;
  if (
    seen === null ||
    !counter.hasOpenShift ||
    !counter.terminal?.hasOpenSession
  )
    return null;
  const age = now.getTime() - seen;
  if (age < QUIET_AFTER_MS) return null;
  return `Not heard from for ${duration(age)}, though a shift is open and someone is still signed in there. It may be offline or switched off.`;
}

/** Dotted numeric versions compared part by part ("1.10.0" > "1.9.3"); pre-release tags ignored. */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) =>
    v
      .split(/[-+]/)[0]!
      .split(".")
      .map((n) => Number.parseInt(n, 10) || 0);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const diff = (x[i] ?? 0) - (y[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** The newest app version any counter in use at the branch reports; null when none has. */
export function newestVersion(
  counters: readonly TerminalCounterView[],
): string | null {
  let newest: string | null = null;
  for (const counter of counters) {
    const version = counter.isActive
      ? (counter.terminal?.appVersion ?? null)
      : null;
    if (
      version !== null &&
      (newest === null || compareVersions(version, newest) > 0)
    )
      newest = version;
  }
  return newest;
}

/** The open shift in a line: "S-0412 · Nimal Perera, since 09:02". */
export function openShiftText(
  counter: TerminalCounterView,
  timeZone: string,
  now: Date = new Date(),
): string | null {
  const shift = counter.openShift;
  if (!shift) return counter.hasOpenShift ? "A shift is open" : null;
  const who = shift.staffName ? ` · ${shift.staffName}` : "";
  return `${shift.shiftNumber}${who}, since ${branchTime(shift.openedAt, timeZone, now)}`;
}
