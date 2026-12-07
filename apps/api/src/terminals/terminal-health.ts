import type { TerminalHealthReport } from "@pharmaceylon/shared";
import { invalid } from "./terminal-wire";

const MAX_COUNT = 1_000_000;
// A day's slack either way: the counter's clock can be off, but not by years.
const PLAUSIBLE_PAST_MS = 10 * 365 * 86_400_000;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function only(value: Record<string, unknown>, keys: readonly string[]): void {
  if (Object.keys(value).some((key) => !keys.includes(key))) invalid();
}

function count(value: unknown): number {
  if (
    !Number.isSafeInteger(value) ||
    (value as number) < 0 ||
    (value as number) > MAX_COUNT
  )
    invalid();
  return value as number;
}

function moment(value: unknown, now: number): number {
  if (!Number.isSafeInteger(value)) invalid();
  const at = value as number;
  if (at < now - PLAUSIBLE_PAST_MS || at > now + 86_400_000) invalid();
  return at;
}

// A shop's unsent offline sales can't plausibly pass this (minor units, about 10 billion rupees).
const MAX_TOTAL_MINOR = 1_000_000_000_000;

function parseUnsyncedSales(value: unknown): { count: number; totalMinor: number } {
  if (!isRecord(value)) invalid();
  only(value, ["count", "totalMinor"]);
  const total = value.totalMinor;
  if (!Number.isSafeInteger(total) || (total as number) < 0 || (total as number) > MAX_TOTAL_MINOR)
    invalid();
  return { count: count(value.count), totalMinor: total as number };
}

/**
 * W6 #68 Phase C: a check-in's `health`, exactly as `TerminalHealthReport` describes it and nothing
 * more, before it is stored. It is the counter's own reading and only ever displayed, but it is
 * still bounded: whole numbers, plausible times, known reasons, no extra keys.
 */
export function parseHealthReport(
  raw: unknown,
  now = Date.now(),
): TerminalHealthReport {
  if (!isRecord(raw)) invalid();
  only(raw, [
    "freeDiskBytes",
    "clock",
    "lastBackupAt",
    "backupFailures",
    "undeliveredSupportRecords",
    "unresolvedCardPayments",
    "unsyncedSales",
  ]);
  const disk = raw.freeDiskBytes;
  if (disk !== null && (!Number.isSafeInteger(disk) || (disk as number) < 0))
    invalid();
  const clock = raw.clock;
  if (!isRecord(clock)) invalid();
  let parsedClock: TerminalHealthReport["clock"];
  if (clock.trusted === true) {
    only(clock, ["trusted", "anchoredAt"]);
    parsedClock = { trusted: true, anchoredAt: moment(clock.anchoredAt, now) };
  } else if (clock.trusted === false) {
    only(clock, ["trusted", "reason"]);
    if (clock.reason !== "NO_ANCHOR" && clock.reason !== "NEW_BOOT") invalid();
    parsedClock = { trusted: false, reason: clock.reason };
  } else invalid();
  return {
    freeDiskBytes: disk as number | null,
    clock: parsedClock,
    lastBackupAt:
      raw.lastBackupAt === null ? null : moment(raw.lastBackupAt, now),
    backupFailures: count(raw.backupFailures),
    undeliveredSupportRecords: count(raw.undeliveredSupportRecords),
    unresolvedCardPayments: count(raw.unresolvedCardPayments),
    ...(raw.unsyncedSales === undefined
      ? {}
      : { unsyncedSales: parseUnsyncedSales(raw.unsyncedSales) }),
  };
}
