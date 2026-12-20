import { ownerDigestOf, PUSH_SNOOZE_ACTION_ID } from "@pharmaceylon/shared";
import type { Href } from "expo-router";
import type { NotificationItem } from "../api/notifications";
import { alertActions, decisionTargetOf } from "../alerts/presentation";
import { shellWords as words } from "../i18n/shell.words";
import { t } from "../i18n/words";
import { pushNotificationId } from "./device";

/**
 * Opening a push (M2 #398 Phase 3 part 2). A tap can arrive while the app is locked or still
 * starting, so it is kept here until the tabs are showing, then read signed in and opened:
 * - a decision the phone can make opens the decision screen, also from a task notice whose
 *   `metadata.kind` is one (Phase 2 item 6);
 * - anything else opens the Alerts tab on that alert, whose button opens it on the web.
 *
 * Phone phase 2: "Snooze 1 h" on the push opens the app too. It waits here the same way, and the
 * snooze is sent only once the app is unlocked and signed in: the access token lives in memory,
 * so nothing can be sent from the lock screen.
 */

export type PushTap = {
  /** Expo's id for the delivered push, so one tap is handled once. */
  key: string;
  /** A plain tap on the push. */
  isDefaultAction: boolean;
  /** The button pressed, when it wasn't a plain tap; only "Snooze 1 h" is acted on. */
  actionId?: string;
  data: unknown;
};

/** A push waiting for unlock: the alert, and whether its "Snooze 1 h" button was pressed. */
export type PendingPush = { id: string; snooze: boolean };

export function createPendingOpen() {
  let pending: PendingPush | null = null;
  const seen = new Set<string>();
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const listener of listeners) listener();
  };

  return {
    /** A tap on a push, from the listener or from the push that launched the app. */
    tapped(tap: PushTap): void {
      const snooze = !tap.isDefaultAction && tap.actionId === PUSH_SNOOZE_ACTION_ID;
      if ((!tap.isDefaultAction && !snooze) || seen.has(tap.key)) return;
      seen.add(tap.key);
      const id = pushNotificationId(tap.data);
      if (!id) return;
      pending = { id, snooze };
      changed();
    },
    peek: () => pending,
    /** The tabs take it once they are ready. */
    take(): PendingPush | null {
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
  // Phone plan Phase 3: a summary notice opens the summary, on the day it was for.
  const digest = item.archivedAt ? null : ownerDigestOf(item.metadata);
  if (digest) return { pathname: "/digest", params: { kind: digest.kind, date: digest.dateKey } };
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

/**
 * What "Snooze 1 h" on a push does once the alert has been read signed in, by the Alerts tab's
 * own rules (`alertActions`): `snooze` it; `already` snoozed, so only say so; or `open` it as a
 * tap would, for a decision, a task notice (snoozed on Work under the task's rules) or an
 * archived alert. The API only puts the button on alerts that can be snoozed; this checks again.
 */
export type PushSnoozePlan = "snooze" | "already" | "open";

export function pushSnoozePlan(
  item: Pick<
    NotificationItem,
    "requiresAction" | "actions" | "archivedAt" | "snoozedUntil" | "metadata"
  >,
  now: number = Date.now(),
): PushSnoozePlan {
  if (item.requiresAction || decisionTargetOf(item) || isTaskNotice(item)) return "open";
  const snoozedUntil = item.snoozedUntil ? Date.parse(item.snoozedUntil) : NaN;
  if (!item.archivedAt && snoozedUntil > now) return "already";
  return alertActions({ archivedAt: item.archivedAt, snoozedUntil: null }).snooze
    ? "snooze"
    : "open";
}

/** The short line the Alerts tab shows after a snooze from a push (`?notice=`). */
export const PUSH_NOTICES = {
  snoozed: words.pushSnoozed,
  "snooze-failed": words.pushSnoozeFailed,
} as const;
export type PushNotice = keyof typeof PUSH_NOTICES;

export function pushNoticeText(value: unknown): string | null {
  return typeof value === "string" && value in PUSH_NOTICES
    ? t(PUSH_NOTICES[value as PushNotice])
    : null;
}

/** Where the app goes after "Snooze 1 h": Alerts with the line, on the alert if it failed. */
export function routeAfterSnooze(id: string, ok: boolean): Href {
  return ok
    ? { pathname: "/alerts", params: { notice: "snoozed" } }
    : { pathname: "/alerts", params: { open: id, notice: "snooze-failed" } };
}
