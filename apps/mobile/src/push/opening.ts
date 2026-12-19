import type { Href } from "expo-router";
import type { NotificationItem } from "../api/notifications";
import { decisionTargetOf } from "../alerts/presentation";
import { pushNotificationId } from "./device";

/**
 * Opening a push (M2 #398 Phase 3 part 2). A tap can arrive while the app is locked or still
 * starting, so it is kept here until the tabs are showing, then read signed in and opened:
 * - a decision the phone can make opens the decision screen, also from a task notice whose
 *   `metadata.kind` is one (Phase 2 item 6);
 * - anything else opens the Alerts tab on that alert, whose button opens it on the web.
 */

export type PushTap = {
  /** Expo's id for the delivered push, so one tap is handled once. */
  key: string;
  /** Only a plain tap opens something; other buttons are ignored. */
  isDefaultAction: boolean;
  data: unknown;
};

export function createPendingOpen() {
  let pending: string | null = null;
  const seen = new Set<string>();
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const listener of listeners) listener();
  };

  return {
    /** A tap on a push, from the listener or from the push that launched the app. */
    tapped(tap: PushTap): void {
      if (!tap.isDefaultAction || seen.has(tap.key)) return;
      seen.add(tap.key);
      const id = pushNotificationId(tap.data);
      if (!id) return;
      pending = id;
      changed();
    },
    peek: () => pending,
    /** The tabs take it once they are ready. */
    take(): string | null {
      const id = pending;
      pending = null;
      if (id) changed();
      return id;
    },
    /** Signing out drops a tap that was never opened. */
    clear(): void {
      if (!pending) return;
      pending = null;
      changed();
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export type PendingOpen = ReturnType<typeof createPendingOpen>;

/** Where a tapped push goes, once the alert has been read. */
export function routeForAlert(
  item: Pick<NotificationItem, "id" | "actions" | "archivedAt" | "metadata"> &
    Partial<Pick<NotificationItem, "branchId">>,
): Href {
  const decision = item.archivedAt ? null : decisionTargetOf(item);
  if (decision) {
    return {
      pathname: "/decide",
      params: { kind: decision.kind, id: decision.entityId, branch: decision.branchId },
    };
  }
  // A notice that stands for a task opens Work, where the task is (17 Dec 2026): Alerts lists
  // only things to know.
  if (!item.archivedAt && isTaskNotice(item)) return { pathname: "/daily-work" };
  return { pathname: "/alerts", params: { open: item.id } };
}

/** Task notices carry the Daily work item they stand for in `metadata.itemId`. */
export function isTaskNotice(item: Pick<NotificationItem, "metadata">): boolean {
  const meta = item.metadata;
  return (
    typeof meta === "object" &&
    meta !== null &&
    typeof (meta as { itemId?: unknown }).itemId === "string"
  );
}
