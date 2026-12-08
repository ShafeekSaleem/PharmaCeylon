import { formatDisplayDate, type OfflineCounterCardView } from "@pharmaceylon/shared";

export type BackupCounterState = Readonly<{
  /** "Counter 1 · Front desk PC", or null when none is chosen. */
  counter: string | null;
  /** The short answer to "could it sell offline right now?". */
  answer: string;
  /** Why not, when it couldn't. */
  detail?: string;
  tone: "ok" | "pending" | "blocked";
}>;

function time(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function until(ms: number, now: number): string {
  const sameDay = new Date(ms).toDateString() === new Date(now).toDateString();
  return sameDay ? `${time(ms)} today` : `${formatDisplayDate(new Date(ms))} ${time(ms)}`;
}

/** Whether the branch's backup counter holds a current offline permission, in words. */
export function backupCounterState(
  card: OfflineCounterCardView,
  offlineEnabled: boolean,
  now: number = Date.now(),
): BackupCounterState {
  const c = card.counter;
  if (!c) {
    return {
      counter: null,
      answer: "No",
      detail: "No backup counter is chosen yet. Assign one in Counters.",
      tone: "blocked",
    };
  }
  const counter = c.counterLabel ? `${c.counterLabel} · ${c.computerLabel}` : c.computerLabel;
  if (c.disabled) {
    return { counter, answer: "No", detail: "This computer was revoked or retired. Choose another in Counters.", tone: "blocked" };
  }
  if (!offlineEnabled) {
    return { counter, answer: "No", detail: "Offline selling is off for this branch.", tone: "blocked" };
  }
  if (!c.grant) {
    return {
      counter,
      answer: "Not yet",
      detail: "It gets its first offline permission the next time it syncs online.",
      tone: "pending",
    };
  }
  if (c.grant.expiresAt <= now) {
    return {
      counter,
      answer: "No",
      detail: `Its offline permission ended ${until(c.grant.expiresAt, now)}. It renews when the counter is next online.`,
      tone: "blocked",
    };
  }
  return { counter, answer: `Yes, until ${until(c.grant.expiresAt, now)}`, tone: "ok" };
}
