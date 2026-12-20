import {
  APPROVAL_COVER_MAX_AHEAD_DAYS,
  APPROVAL_COVER_MAX_DAYS,
  type ApprovalCoverView,
} from "@pharmaceylon/shared";
import { localDateWords } from "../i18n/dates";
import { t } from "../i18n/words";
import { ownerWords } from "./owner.words";
import { ownerPlansWords } from "./ownerPlans.words";

/** Phone plan Phase 3 item 6: how "Approval cover" reads and the day choices. */

export function shiftDay(key: string, days: number): string {
  const date = new Date(`${key}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round(
    (new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) / 86_400_000,
  );
}

/** "Mon 22 Dec". */
export function dayWords(key: string): string {
  return localDateWords(
    new Date(`${key}T00:00:00Z`).toLocaleDateString("en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    }),
  );
}

/** "Mon 22 Dec to Sun 28 Dec · 7 days". */
export function rangeWords(startsOn: string, endsOn: string): string {
  const days = daysBetween(startsOn, endsOn) + 1;
  const range = t(ownerWords.dateRange, { start: dayWords(startsOn), end: dayWords(endsOn) });
  return `${range} · ${t(ownerPlansWords.coverDays, { count: days })}`;
}

/** The first and last day after a step, kept within the rules the API checks. */
export function stepRange(
  range: { startsOn: string; endsOn: string },
  which: "start" | "end",
  by: number,
  todayKey: string,
): { startsOn: string; endsOn: string } {
  const lastStart = shiftDay(todayKey, APPROVAL_COVER_MAX_AHEAD_DAYS);
  if (which === "start") {
    let startsOn = shiftDay(range.startsOn, by);
    if (startsOn < todayKey) startsOn = todayKey;
    if (startsOn > lastStart) startsOn = lastStart;
    // The cover keeps its length when the first day moves.
    const length = daysBetween(range.startsOn, range.endsOn);
    return { startsOn, endsOn: shiftDay(startsOn, length) };
  }
  let endsOn = shiftDay(range.endsOn, by);
  if (endsOn < range.startsOn) endsOn = range.startsOn;
  const last = shiftDay(range.startsOn, APPROVAL_COVER_MAX_DAYS - 1);
  if (endsOn > last) endsOn = last;
  return { startsOn: range.startsOn, endsOn };
}

/** "Kumari covers your approvals" or "You cover Shafeek's approvals". */
export function coverTitle(cover: ApprovalCoverView, viewerId: string | null): string {
  return cover.cover.id === viewerId
    ? t(ownerPlansWords.coverYouCover, { name: cover.grantor.name })
    : t(ownerPlansWords.coverCoversYours, { name: cover.cover.name });
}

export function stateWords(cover: ApprovalCoverView): string {
  if (cover.state === "running") return t(ownerPlansWords.coverRunning);
  if (cover.state === "upcoming") return t(ownerPlansWords.coverUpcoming);
  return t(cover.endedEarlyAt ? ownerPlansWords.coverEndedEarly : ownerPlansWords.coverEnded);
}

/** The sentence under "Hand over approvals", saying what it will do. */
export function handOverSummary(name: string, branches: string[], startsOn: string, endsOn: string): string {
  return t(ownerPlansWords.coverSummary, {
    name,
    branches: branches.join(", "),
    start: dayWords(startsOn),
    end: dayWords(endsOn),
  });
}
