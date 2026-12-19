/**
 * Phone phase 2: buttons on a push. The API names the button set (Expo's `categoryId`) on a push
 * that may have them; the phone app makes the same set with `setNotificationCategoryAsync`. A
 * phone on an older app has no such set and shows the push without buttons.
 *
 * "Snooze 1 h" goes only on a push for one alert that the Alerts tab could snooze: not a decision
 * and not a notice that stands for a Daily work task (those follow the task's own rules on Work).
 * The push still carries only the notification's id, and its words stay generic (D5).
 */
export const PUSH_SNOOZE_CATEGORY_ID = "alert-snooze";
/** The button's id, as the phone hears it in the push's `actionIdentifier`. */
export const PUSH_SNOOZE_ACTION_ID = "snooze-1h";
/** The button's words on the push. */
export const PUSH_SNOOZE_ACTION_TITLE = "Snooze 1 h";

/**
 * Notices for a Daily work task carry `:work:` (`operational:<branch>:work:<item>:<kind>`) or
 * `:work-assigned:` (the "New task" notice) in their dedupe key: the same test as the API's
 * `tasks=exclude`, which keeps them off the phone's Alerts tab.
 */
export function isTaskNoticeKey(dedupeKey: string): boolean {
  return dedupeKey.includes(":work:") || dedupeKey.includes(":work-assigned:");
}
