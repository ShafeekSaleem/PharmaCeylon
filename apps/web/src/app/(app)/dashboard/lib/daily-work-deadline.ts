import { DISPLAY_LOCALE, type DailyWorkItem } from "@pharmaceylon/shared";

export type FormattedDeadline = {
  primary: string;
  secondary: string;
  overdue: boolean;
};

const STOCKTAKE_CLOCK = new Set(["stocktakes"]);

/** Date-only deadlines print as end of day; stocktakes may show a clock time. */
export function formatWorkDeadline(
  item: DailyWorkItem,
  timezone: string,
  asOf: string,
): FormattedDeadline {
  if (!item.dueAt) {
    const since = new Date(item.createdAt).toLocaleTimeString(DISPLAY_LOCALE, {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: timezone,
    });
  return {
      primary: "No deadline",
      secondary: `Since ${since} Sri Lanka time`,
      overdue: false,
    };
  }
  const showClock = STOCKTAKE_CLOCK.has(item.category);
  const date = new Date(item.dueAt).toLocaleDateString(DISPLAY_LOCALE, {
    day: "numeric",
    month: "short",
    timeZone: timezone,
  });
  const primary = showClock
    ? `${date}, ${new Date(item.dueAt).toLocaleTimeString(DISPLAY_LOCALE, {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: timezone,
      })}`
    : `${date}, end of day`;
  return {
    primary,
    secondary: "Sri Lanka time",
    overdue: item.overdue,
  };
}

export function formatInstantInTimezone(
  iso: string,
  timezone: string,
): { primary: string; secondary: string } {
  const date = new Date(iso);
  return {
    primary: `${date.toLocaleDateString(DISPLAY_LOCALE, {
      day: "numeric",
      month: "short",
      timeZone: timezone,
    })}, ${date.toLocaleTimeString(DISPLAY_LOCALE, {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: timezone,
    })}`,
    secondary: "Sri Lanka time",
  };
}

export function updatedLabel(asOf: string, timezone: string): string {
  const time = new Date(asOf).toLocaleTimeString(DISPLAY_LOCALE, {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: timezone,
  });
  return `Updated ${time} Sri Lanka time`;
}