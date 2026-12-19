import { NotificationCategory } from "@prisma/client";
import { isTaskNoticeKey, PUSH_SNOOZE_CATEGORY_ID } from "@pharmaceylon/shared";

/**
 * Phone app review, Phase 1 item 4: which Android channel a push goes to, quiet hours and the
 * branches a person wants pushes from. Pure rules, so they are tested without a phone or Expo.
 */

/**
 * The Android channels the phone app creates. Each can be set on the phone (sound, buzz, or off)
 * in Android's own notification settings.
 *
 * `alerts` is the channel every phone has had since pushes started, so it stays the one for
 * decisions: a phone on an older app still gets those at high importance. A channel an older
 * app never made falls back to Android's default channel, so nothing is lost before an update.
 */
export const PUSH_CHANNELS = {
  decisions: "alerts",
  stock: "stock",
  general: "general",
  /** Used during quiet hours: low importance, so the alert arrives with no sound or buzz. */
  quiet: "quiet",
} as const;
export type PushChannelId = (typeof PUSH_CHANNELS)[keyof typeof PUSH_CHANNELS];

const STOCK_CATEGORIES: ReadonlySet<NotificationCategory> = new Set([
  NotificationCategory.inventory,
  NotificationCategory.expiry,
]);

/** One push can carry several alerts: a decision in it wins, then stock when that's all it is. */
export function pushChannelFor(
  items: readonly { requiresAction: boolean; category: NotificationCategory }[],
): PushChannelId {
  if (items.some((item) => item.requiresAction)) return PUSH_CHANNELS.decisions;
  if (items.length > 0 && items.every((item) => STOCK_CATEGORIES.has(item.category))) {
    return PUSH_CHANNELS.stock;
  }
  return PUSH_CHANNELS.general;
}

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** "22:30" → 1350; anything else → null. */
export function minutesFromTime(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = TIME.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/** Minutes since midnight at `now` in the pharmacy's time zone. */
export function minutesInZone(timeZone: string, now: Date): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? 0);
  const minute = Number(parts.find((part) => part.type === "minute")?.value ?? 0);
  return (hour % 24) * 60 + minute;
}

/**
 * Whether `minutes` falls in quiet hours from `from` up to (not including) `to`. Hours that cross
 * midnight ("22:00" to "07:00") work; equal or missing times mean no quiet hours.
 */
export function inQuietHours(from: unknown, to: unknown, minutes: number): boolean {
  const start = minutesFromTime(from);
  const end = minutesFromTime(to);
  if (start === null || end === null || start === end) return false;
  return start < end ? minutes >= start && minutes < end : minutes >= start || minutes < end;
}

/** The branch ids a person chose, or null for every branch (also for anything unreadable). */
export function chosenBranchIds(value: unknown): ReadonlySet<string> | null {
  if (!Array.isArray(value)) return null;
  return new Set(value.filter((id): id is string => typeof id === "string"));
}

/** An alert with no branch (a tenant-wide one) is always pushed. */
export function branchChosen(chosen: ReadonlySet<string> | null, branchId: string | null): boolean {
  return chosen === null || branchId === null || chosen.has(branchId);
}

/**
 * Phone phase 2: the button set a push carries (Expo's `categoryId`), or none. "Snooze 1 h" only
 * on a push for one alert the phone's Alerts tab could snooze: one alert, because the push names
 * only the newest and a snooze must not hide alerts the person never saw; not a decision; not a
 * notice for a Daily work task, which is snoozed on Work under the task's own rules.
 */
export function pushCategoryFor(
  items: readonly { requiresAction: boolean; dedupeKey: string }[],
): string | undefined {
  if (items.length !== 1) return undefined;
  const [item] = items;
  if (item.requiresAction || isTaskNoticeKey(item.dedupeKey)) return undefined;
  return PUSH_SNOOZE_CATEGORY_ID;
}
