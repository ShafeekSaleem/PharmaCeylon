import type { BulkResult } from "./notifications-client";

function dayKey(date: Date) {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

/** "Today", "Yesterday" or "Earlier", by the computer's own day. */
export function dayGroup(
  value: string,
  now = new Date(),
): "Today" | "Yesterday" | "Earlier" {
  const at = new Date(value);
  if (dayKey(at) === dayKey(now)) return "Today";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (dayKey(at) === dayKey(yesterday)) return "Yesterday";
  return "Earlier";
}

/** One line for a bulk result: what was done, and what was skipped and why. */
export function bulkSummary(verb: string, result: BulkResult): string {
  const done = result.done.length;
  const failed = result.failed.length;
  const head = `${verb} ${done} notification${done === 1 ? "" : "s"}.`;
  if (!failed) return head;
  const reasons = [...new Set(result.failed.map((row) => row.reason))].join(
    "; ",
  );
  return `${head} ${failed} couldn’t be: ${reasons}.`;
}
