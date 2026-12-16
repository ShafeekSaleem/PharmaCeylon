/**
 * Short words for a notification on a phone (M2 #398, Dec 15 enhancements). The stored title and
 * message are written for the web's bell and the critical email, so they name the branch, repeat
 * the reference and run to several sentences. A phone row has room for one line of each:
 *
 * - `notificationHeadline`: the title without the branch it names (the row shows the branch on
 *   its own), at most `HEADLINE_MAX` characters.
 * - `notificationSummary`: one short line from the notification's own figures where it carries
 *   them (low stock, expiry), otherwise the message's first sentence, at most `SUMMARY_MAX`.
 *
 * The API adds both to each notification it lists, and the phone falls back to these same
 * helpers when it talks to an API that doesn't send them yet. The full title and message stay
 * as they are and show when an alert is opened.
 */

export const HEADLINE_MAX = 48;
export const SUMMARY_MAX = 64;

export type NotificationSummaryInput = {
  title: string;
  message?: string | null;
  entityType?: string | null;
  metadata?: unknown;
  branch?: { name: string } | null;
};

/** Cut at a word boundary and end with an ellipsis when `text` is longer than `max`. */
export function shortenText(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  const base = space > max * 0.5 ? cut.slice(0, space) : cut;
  return `${base.replace(/[\s,;:·—-]+$/u, "")}…`;
}

/** The text when it is one, else "" (rows read from older data or test doubles may lack it). */
function textOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function branchName(input: NotificationSummaryInput): string | undefined {
  return textOf(input.branch?.name).trim() || undefined;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The title without "at "Branch"" (or "at Branch") and with the counter wording shortened. */
export function notificationHeadline(input: NotificationSummaryInput): string {
  let title = textOf(input.title).replace(/\s+/g, " ").trim();
  // "Approved — waiting at the counter · TR-0042" (work notifications for the counter).
  title = title.replace(/^Approved\s+[—-]\s+waiting at the counter\b/i, "Waiting at the counter");
  title = title.replace(/\s+at\s+"[^"]+"/g, "");
  const branch = branchName(input);
  if (branch) {
    title = title.replace(new RegExp(`\\s+at\\s+${escapeRegExp(branch)}(?=$|[\\s.,·])`, "g"), "");
  }
  return shortenText(title, HEADLINE_MAX);
}

function numberAt(metadata: unknown, key: string): number | null {
  if (!metadata || typeof metadata !== "object") return null;
  const value = (metadata as Record<string, unknown>)[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** The message's first sentence (or clause before " · "), for any other notification. */
function firstSentence(message: string, branch: string | undefined): string {
  let text = message.replace(/\s+/g, " ").trim();
  if (branch) {
    text = text.replace(new RegExp(`\\s+(?:at|in PharmaCeylon POS at)\\s+${escapeRegExp(branch)}\\b`, "g"), "");
  }
  const sentence = /^(.+?[.!?])(?:\s|$)/.exec(text);
  return (sentence ? sentence[1] : text).replace(/\.$/, "");
}

/** One short line for the row under the headline, or `null` when there is nothing to add. */
export function notificationSummary(input: NotificationSummaryInput): string | null {
  const { metadata } = input;
  if (input.entityType === "inventory_alert") {
    const selling = numberAt(metadata, "sellingOutCount") ?? 0;
    const out = numberAt(metadata, "outCount") ?? 0;
    if (selling > 0) return `${selling} out and still selling`;
    if (out > 0) return `${out} out of stock`;
    return "Below the reorder level";
  }
  if (input.entityType === "expiry_alert") {
    const expired = numberAt(metadata, "expiredCount") ?? 0;
    if (expired > 0) return `${plural(expired, "expired batch", "expired batches")} still on hand`;
    return "Expiring soon";
  }
  const message = textOf(input.message).trim();
  if (!message) return null;
  const line = firstSentence(message, branchName(input));
  return line ? shortenText(line, SUMMARY_MAX) : null;
}
