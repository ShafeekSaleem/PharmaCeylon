import {
  OWNER_DIGEST_CLOSE_TIMES,
  OWNER_DIGEST_DEFAULT_CLOSE_TIME,
  OWNER_DIGEST_MORNING_TIME,
  type OwnerDigestKind,
} from "@pharmaceylon/shared";
import {
  addDays,
  businessDateKey,
  dateKeyToUtc,
  safeTimeZone,
  startOfBusinessDay,
} from "../../common/business-date.util";

/** The morning summary is not sent after this time: by noon it is old news. */
export const MORNING_LAST_MINUTE = 12 * 60;

function minutesOf(time: string): number {
  const [hour, minute] = time.split(":").map(Number);
  return hour * 60 + minute;
}

export function shiftDateKey(key: string, days: number): string {
  return addDays(dateKeyToUtc(key), days).toISOString().slice(0, 10);
}

/** A stored close time, or the default when it is not one of the choices. */
export function closeTimeOf(value: unknown): string {
  return (OWNER_DIGEST_CLOSE_TIMES as readonly unknown[]).includes(value)
    ? (value as string)
    : OWNER_DIGEST_DEFAULT_CLOSE_TIME;
}

/**
 * The pharmacy day whose summary of `kind` is due now, or null. The morning summary covers
 * yesterday and is due from 07:30 until noon; the day-close summary covers today and is due from
 * the picked time until midnight. A server that was asleep at the hour still sends it while the
 * window lasts, and never after.
 */
export function ownerDigestDue(
  kind: OwnerDigestKind,
  timeZone: string,
  closeTime: unknown,
  now: Date,
): string | null {
  const zone = safeTimeZone(timeZone);
  const today = businessDateKey(zone, now);
  const minutes = (now.getTime() - startOfBusinessDay(zone, today).getTime()) / 60_000;
  if (kind === "morning") {
    const from = minutesOf(OWNER_DIGEST_MORNING_TIME);
    return minutes >= from && minutes < MORNING_LAST_MINUTE ? shiftDateKey(today, -1) : null;
  }
  return minutes >= minutesOf(closeTimeOf(closeTime)) ? today : null;
}

/** What the notice says in the Alerts list. The push itself stays generic (D5). */
export function digestNoticeText(kind: OwnerDigestKind): { title: string; message: string } {
  return kind === "morning"
    ? {
        title: "Morning summary",
        message: "Yesterday's sales against last week, cash at close and what needs you.",
      }
    : {
        title: "Day-close summary",
        message: "Today's sales against last week, cash differences and what needs you.",
      };
}
