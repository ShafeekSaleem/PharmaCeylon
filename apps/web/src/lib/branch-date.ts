import { DISPLAY_LOCALE } from "@pharmaceylon/shared";

export function branchDateKey(
  timeZone: string | undefined,
  now = Date.now(),
): string {
  const parts = new Intl.DateTimeFormat(DISPLAY_LOCALE, {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const { year, month, day } = Object.fromEntries(
    parts.map(({ type, value }) => [type, value]),
  );
  return `${year}-${month}-${day}`;
}
