import {
  formatAmount,
  formatDayMonth,
  formatDisplayTime,
  WEB_CURRENCY,
} from "@pharmaceylon/shared";
import { localDateWords } from "../i18n/dates";
import { shellWords as words } from "../i18n/shell.words";
import { type Phrase, t } from "../i18n/words";

/** "NP" for "Nimal Perera"; one letter for a single name. */
export function initialsOf(fullName: string | null | undefined): string {
  const parts = (fullName ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0]!.charAt(0);
  const last = parts.length > 1 ? parts[parts.length - 1]!.charAt(0) : "";
  return (first + last).toUpperCase();
}

/** "Good afternoon, Nimal" at the top of Today, by the phone's clock. */
export function greeting(fullName: string | null | undefined, date: Date = new Date()): string {
  const hour = date.getHours();
  const part = t(
    hour < 12 ? words.greetMorning : hour < 17 ? words.greetAfternoon : words.greetEvening,
  );
  const first = (fullName ?? "").trim().split(/\s+/)[0];
  return first ? t(words.greetName, { greeting: part, name: first }) : part;
}

const WEEKDAYS: readonly Phrase[] = [
  words.sunday,
  words.monday,
  words.tuesday,
  words.wednesday,
  words.thursday,
  words.friday,
  words.saturday,
];

const MONTHS: readonly Phrase[] = [
  words.january,
  words.february,
  words.march,
  words.april,
  words.may,
  words.june,
  words.july,
  words.august,
  words.september,
  words.october,
  words.november,
  words.december,
];

/** "Saturday 12 December", the header date in the mockups, in the chosen language. */
export function headerDate(date: Date): string {
  return t(words.headerDate, {
    weekday: t(WEEKDAYS[date.getDay()]!),
    day: date.getDate(),
    month: t(MONTHS[date.getMonth()]!),
  });
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "LKR 142,300.00", as the web writes money. */
export function formatMoney(value: number): string {
  return `${WEB_CURRENCY} ${formatAmount(value)}`;
}

/** "35 min", "10 h", "2 days": how long something has lasted. */
export function durationText(ms: number): string {
  const age = Math.max(0, ms);
  if (age < HOUR) return t(words.durationMinutes, { count: Math.max(1, Math.floor(age / MINUTE)) });
  if (age < 2 * DAY) return t(words.durationHours, { count: Math.floor(age / HOUR) });
  return t(words.durationDays, { count: Math.floor(age / DAY) });
}

/**
 * The status line at the top of a tab: "Updated just now", "Updated 2 min ago", then the clock
 * time ("Last updated 14:30") once it is an hour old, with the day if it was another day.
 */
export function updatedText(at: number, now: number = Date.now()): string {
  const age = Math.max(0, now - at);
  if (age < MINUTE) return t(words.updatedJustNow);
  if (age < HOUR) return t(words.updatedMinutesAgo, { minutes: Math.floor(age / MINUTE) });
  return t(words.lastUpdated, { when: clockText(at, now) });
}

/** "14:30" for today, "11 Dec, 14:30" for another day (the month in the chosen language). */
export function clockText(at: number, now: number = Date.now()): string {
  const time = formatDisplayTime(at);
  return formatDayMonth(at) === formatDayMonth(now)
    ? time
    : `${localDateWords(formatDayMonth(at))}, ${time}`;
}

/** An alert's time on the right of its row: "14:30" today, else "11 Dec". */
export function shortWhen(at: string | number, now: number = Date.now()): string {
  return formatDayMonth(at) === formatDayMonth(now)
    ? formatDisplayTime(at)
    : localDateWords(formatDayMonth(at));
}

/**
 * "1 task", "3 tasks". English only: for words in the chosen language, give `t` a counted
 * phrase (`{ one, other }` with `{count}`) instead.
 */
export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}
