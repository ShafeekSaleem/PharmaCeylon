import {
  formatAmount,
  formatDayMonth,
  formatDisplayTime,
  WEB_CURRENCY,
} from "@pharmaceylon/shared";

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
  const part = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const first = (fullName ?? "").trim().split(/\s+/)[0];
  return first ? `${part}, ${first}` : part;
}

/** "Saturday 12 December", the header date in the mockups. */
export function headerDate(date: Date): string {
  return date.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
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
  if (age < HOUR) return `${Math.max(1, Math.floor(age / MINUTE))} min`;
  if (age < 2 * DAY) return `${Math.floor(age / HOUR)} h`;
  return `${Math.floor(age / DAY)} days`;
}

/**
 * The status line at the top of a tab: "Updated just now", "Updated 2 min ago", then the clock
 * time ("Last updated 14:30") once it is an hour old, with the day if it was another day.
 */
export function updatedText(at: number, now: number = Date.now()): string {
  const age = Math.max(0, now - at);
  if (age < MINUTE) return "Updated just now";
  if (age < HOUR) return `Updated ${Math.floor(age / MINUTE)} min ago`;
  return `Last updated ${clockText(at, now)}`;
}

/** "14:30" for today, "11 Dec, 14:30" for another day. */
export function clockText(at: number, now: number = Date.now()): string {
  const time = formatDisplayTime(at);
  return formatDayMonth(at) === formatDayMonth(now) ? time : `${formatDayMonth(at)}, ${time}`;
}

/** An alert's time on the right of its row: "14:30" today, else "11 Dec". */
export function shortWhen(at: string | number, now: number = Date.now()): string {
  return formatDayMonth(at) === formatDayMonth(now) ? formatDisplayTime(at) : formatDayMonth(at);
}

/** "1 task", "3 tasks". */
export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}
