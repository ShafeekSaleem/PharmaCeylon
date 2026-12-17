import type { DailyWorkKind } from "./dashboard";

/**
 * Phone Work phase 4 (Daily work plan, 17 Dec 2026): to-dos ("Call Hemas about the short
 * delivery") and routines, a to-do that comes back on a schedule ("Check the fridge log every
 * Monday"). Pure rules shared by the API, the phone and their tests.
 */

export const WORK_TODO_KINDS = [
  "todo.do",
  "routine.check",
] as const satisfies readonly DailyWorkKind[];

export function isWorkTodoKind(kind: string): boolean {
  return (WORK_TODO_KINDS as readonly string[]).includes(kind);
}

export const WORK_TODO_TITLE_MAX = 120;
export const WORK_TODO_NOTE_MAX = 200;
/** A to-do's due time may be at most this far ahead: 60 days, like an assignment's. */
export const WORK_TODO_DUE_MAX_MS = 60 * 24 * 60 * 60 * 1000;
/** Monthly routines run on day 1 to 28, so every month has the day. */
export const WORK_ROUTINE_MONTH_DAY_MAX = 28;

/** `POST /dashboard/work/todos`. */
export type CreateWorkTodoInput = {
  title: string;
  note?: string;
  /** ISO time; none means no due time. */
  dueAt?: string;
  /** Someone else at the branch (managers only); none means the person adding it. */
  assigneeId?: string;
};

/** A routine's schedule: some days of the week (ISO, 1 = Monday) or one day of the month. */
export type WorkRoutineSchedule =
  | { weekdays: number[]; monthDay: null }
  | { weekdays: []; monthDay: number };

/** `POST /dashboard/work/routines` (managers). */
export type CreateWorkRoutineInput = {
  title: string;
  note?: string;
  assigneeId?: string;
  /** ISO days of the week, 1 = Monday. Send these or `monthDay`, not both. */
  weekdays?: number[];
  monthDay?: number;
};

export type WorkTodoCreated = { id: string; itemId: string };
export type WorkRoutineCreated = {
  id: string;
  /** The first run's business date, "2026-12-22". */
  firstRun: string;
};

/** What `POST /dashboard/work/:itemId/done` and its undo answer. */
export type WorkTodoDoneResult = { itemId: string; done: boolean };

/** A Daily work id for a to-do (`todo:<id>`) or a routine's run (`routine:<id>:<YYYY-MM-DD>`). */
export type WorkTodoItemRef =
  | { type: "todo"; todoId: string }
  | { type: "routine"; routineId: string; runDate: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function workTodoItemId(todoId: string): string {
  return `todo:${todoId}`;
}

export function routineRunItemId(routineId: string, runDate: string): string {
  return `routine:${routineId}:${runDate}`;
}

/** Reads a to-do or routine-run item id; anything else is null. */
export function parseWorkTodoItemId(itemId: string): WorkTodoItemRef | null {
  const parts = itemId.split(":");
  if (parts[0] === "todo" && parts.length === 2 && UUID.test(parts[1]!)) {
    return { type: "todo", todoId: parts[1]!.toLowerCase() };
  }
  if (
    parts[0] === "routine" &&
    parts.length === 3 &&
    UUID.test(parts[1]!) &&
    DATE.test(parts[2]!) &&
    isRealDate(parts[2]!)
  ) {
    return { type: "routine", routineId: parts[1]!.toLowerCase(), runDate: parts[2]! };
  }
  return null;
}

function isRealDate(key: string): boolean {
  const [y, m, d] = key.split("-").map(Number) as [number, number, number];
  const at = new Date(Date.UTC(y, m - 1, d));
  return at.getUTCFullYear() === y && at.getUTCMonth() === m - 1 && at.getUTCDate() === d;
}

/**
 * Checks a new routine's schedule and puts it in one shape: weekdays sorted without repeats, or
 * a month day. Returns an error message for the person when it can't be used.
 */
export function normalizeRoutineSchedule(
  input: Pick<CreateWorkRoutineInput, "weekdays" | "monthDay">,
): WorkRoutineSchedule | { error: string } {
  const weekdays = input.weekdays ?? [];
  const hasWeekdays = weekdays.length > 0;
  const hasMonthDay = input.monthDay !== undefined && input.monthDay !== null;
  if (hasWeekdays === hasMonthDay) {
    return { error: "Pick days of the week or a day of the month." };
  }
  if (hasMonthDay) {
    const day = input.monthDay!;
    if (!Number.isInteger(day) || day < 1 || day > WORK_ROUTINE_MONTH_DAY_MAX) {
      return { error: `Pick a day of the month from 1 to ${WORK_ROUTINE_MONTH_DAY_MAX}.` };
    }
    return { weekdays: [], monthDay: day };
  }
  if (weekdays.some((day) => !Number.isInteger(day) || day < 1 || day > 7)) {
    return { error: "Days of the week are 1 (Monday) to 7 (Sunday)." };
  }
  return { weekdays: [...new Set(weekdays)].sort((a, b) => a - b), monthDay: null };
}

const WEEKDAY_NAMES = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];
export const WORK_WEEKDAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

function ordinal(day: number): string {
  const tens = day % 100;
  if (tens >= 11 && tens <= 13) return `${day}th`;
  switch (day % 10) {
    case 1:
      return `${day}st`;
    case 2:
      return `${day}nd`;
    case 3:
      return `${day}rd`;
    default:
      return `${day}th`;
  }
}

/** "Every Monday", "Every Mon and Thu", "Every weekday", "Every day", "On the 1st of each month". */
export function routineScheduleText(schedule: {
  weekdays: readonly number[];
  monthDay: number | null;
}): string {
  if (schedule.monthDay !== null && schedule.monthDay !== undefined) {
    return `On the ${ordinal(schedule.monthDay)} of each month`;
  }
  const days = [...new Set(schedule.weekdays)].sort((a, b) => a - b);
  if (days.length === 7) return "Every day";
  if (days.length === 5 && days.every((day, index) => day === index + 1)) return "Every weekday";
  if (days.length === 1) return `Every ${WEEKDAY_NAMES[days[0]! - 1]}`;
  const names = days.map((day) => WORK_WEEKDAY_SHORT[day - 1]!);
  return `Every ${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** ISO day of the week (1 = Monday) of a "YYYY-MM-DD" date. */
export function isoWeekdayOfDateKey(dateKey: string): number {
  const [y, m, d] = dateKey.split("-").map(Number) as [number, number, number];
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return day === 0 ? 7 : day;
}

export function addDateKeyDays(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function runsOn(
  dateKey: string,
  schedule: { weekdays: readonly number[]; monthDay: number | null },
): boolean {
  if (schedule.monthDay !== null && schedule.monthDay !== undefined) {
    return Number(dateKey.slice(8, 10)) === schedule.monthDay;
  }
  return schedule.weekdays.includes(isoWeekdayOfDateKey(dateKey));
}

/**
 * The run Daily work shows on `today`: the latest date on or before today the routine falls on,
 * not before it started. The API's SQL does the same over the last 31 days.
 */
export function latestRoutineRun(
  today: string,
  schedule: { weekdays: readonly number[]; monthDay: number | null },
  startsOn: string,
): string | null {
  for (let back = 0; back <= 31; back += 1) {
    const day = addDateKeyDays(today, -back);
    if (day < startsOn) return null;
    if (runsOn(day, schedule)) return day;
  }
  return null;
}

/** The first date on or after `from` the routine falls on ("First on Mon 22 Dec"). */
export function nextRoutineRun(
  from: string,
  schedule: { weekdays: readonly number[]; monthDay: number | null },
): string {
  for (let ahead = 0; ahead <= 31; ahead += 1) {
    const day = addDateKeyDays(from, ahead);
    if (runsOn(day, schedule)) return day;
  }
  return from;
}
