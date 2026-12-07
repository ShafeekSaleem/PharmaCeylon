import type { CounterWorkItem } from "../../shared/ipc-contract";
import { dayMonthYear } from "./format";

/** Approved work waiting at the counter longer than this many days counts as late (UI1 #205). */
export const LATE_AFTER_DAYS = 2;

const dayMonth = (at: Date) => dayMonthYear(at).replace(/ \d{4}$/, "");

/** "Dilini Fernando" → "Dilini F.". */
const short = (name: string | null) => {
  if (!name) return "—";
  const words = name.trim().split(/\s+/);
  return words.length > 1 ? `${words[0]} ${words[words.length - 1]!.charAt(0)}.` : words[0]!;
};

/** Whole calendar days between two moments, in the computer's own time zone. */
function daysBetween(from: Date, to: Date) {
  const a = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  const b = new Date(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

/**
 * How long a queue card has waited at the counter: its time today, else "3 days waiting". The
 * counter has no due date for this work, so waiting longer than `LATE_AFTER_DAYS` is what "late"
 * means here, and only then is the age shown in red.
 */
export function waitingAge(readyAt: string, time: (at: Date) => string, now = new Date()) {
  const ready = new Date(readyAt);
  const days = Math.max(0, daysBetween(ready, now));
  if (days === 0) return { text: time(ready), late: false };
  return { text: `${days} ${days === 1 ? "day" : "days"} waiting`, late: days > LATE_AFTER_DAYS };
}

/**
 * The requested → approved trail as one line under the title: "Requested by Kasun J., 29 Oct ·
 * approved v3 by Dilini F. on the web, 29 Oct · unchanged since approval".
 */
export function trailLine(item: CounterWorkItem): string {
  const on = (iso: string | null | undefined) => (iso ? `, ${dayMonth(new Date(iso))}` : "");
  const parts: string[] = [];
  if (item.requested?.name)
    parts.push(
      `${item.kind === "import_stock" ? "Staged" : "Requested"} by ${short(item.requested.name)}${on(item.requested.at)}`,
    );
  if (item.kind === "transfer_receive") {
    if (item.dispatched?.name)
      parts.push(`dispatched by ${short(item.dispatched.name)}${on(item.dispatched.at)}`);
  } else if (item.approval.state === "not_needed") {
    parts.push("no approval needed");
  } else if (item.approved?.name) {
    const version = item.approval.approvedVersion ? ` v${item.approval.approvedVersion}` : "";
    parts.push(`approved${version} by ${short(item.approved.name)} on the web${on(item.approved.at)}`);
  }
  if (item.approval.state === "matches") parts.push("unchanged since approval");
  const line = parts.join(" · ");
  return line.charAt(0).toUpperCase() + line.slice(1);
}
