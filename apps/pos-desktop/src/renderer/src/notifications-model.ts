import type {
  CounterNotification,
  CounterNotificationsView,
} from "../../shared/ipc-contract";
import type { Page } from "./Shell";

/** How often the counter re-reads its notifications while someone is signed in. */
export const NOTIFICATION_POLL_MS = 60_000;

export const TARGET_PAGE: Record<CounterNotification["target"], Page> = {
  work: "work",
  counter: "counter",
  stock: "stock",
};

export const TARGET_LABEL: Record<CounterNotification["target"], string> = {
  work: "Counter work",
  counter: "Counter alert",
  stock: "Stock",
};

export const OPEN_LABEL: Record<CounterNotification["target"], string> = {
  work: "Open in Counter work",
  counter: "Open This counter",
  stock: "Open Stock",
};

export const SNOOZE_CHOICES = [
  { preset: "1h", label: "For 1 hour" },
  { preset: "tomorrow", label: "Until tomorrow" },
  { preset: "3d", label: "For 3 days" },
] as const;

/**
 * Owner decision D2 (N1 #391): the critical banner. Only for an unread critical notice, only
 * when the person keeps the banner on, never while a sale is open, and not again for a notice
 * already waved away on this screen.
 */
export function bannerNotice(
  view: CounterNotificationsView | null,
  opts: { saleOpen: boolean; hidden: ReadonlySet<string> },
): CounterNotification | null {
  if (!view || !view.bannerEnabled || opts.saleOpen) return null;
  return (
    view.items.find(
      (item) => item.severity === "critical" && !item.readAt && !opts.hidden.has(item.id),
    ) ?? null
  );
}

/** "Just now", "12 min ago", "3 h ago", "2 d ago". */
export function ageText(createdAt: string, now: Date): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - new Date(createdAt).getTime()) / 60_000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.floor(hours / 24)} d ago`;
}

/** The header line: who it's for and how many are unread. */
export function drawerSubtitle(view: CounterNotificationsView): string {
  const unread = view.unread ? `${view.unread} unread` : "all read";
  return `For this counter and for you · ${unread}`;
}
