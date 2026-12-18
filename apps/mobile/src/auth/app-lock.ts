import type { AppStateStatus } from "react-native";
import type { AuthStatus } from "./auth-store";

/**
 * How long the app may sit in the background before it asks for the phone's lock again (D2), until
 * the person picks another time on the profile page (Phase 1: 1, 5 or 15 minutes). A quick switch
 * to another app and back, such as reading a text, doesn't lock it.
 */
export const LOCK_AFTER_BACKGROUND_MS = 60_000;

/**
 * Watches the app going to the background and coming back, and calls `onLock` when it was away
 * for `lockAfterMs` or more. Android reports `background` once the app is out of sight.
 * `lockAfterMs` may be a function, read when the app comes back, so a new choice on the profile
 * page holds at once.
 */
export function createBackgroundLock({
  onLock,
  now = Date.now,
  lockAfterMs = LOCK_AFTER_BACKGROUND_MS,
}: {
  onLock: () => void;
  now?: () => number;
  lockAfterMs?: number | (() => number);
}) {
  let backgroundedAt: number | null = null;
  return {
    handleAppState(next: AppStateStatus): void {
      if (next === "background") {
        backgroundedAt ??= now();
        return;
      }
      if (next !== "active" || backgroundedAt === null) return;
      const away = now() - backgroundedAt;
      backgroundedAt = null;
      const limit = typeof lockAfterMs === "function" ? lockAfterMs() : lockAfterMs;
      if (away >= limit) onLock();
    },
  };
}

/**
 * What the root layout shows for where the person stands (phone app review, Phase 0).
 *
 * Locking after time away used to swap the tabs out for the unlock screen, which threw away
 * anything half done: a purchase order being built, a to-do, a reject reason. Now, once the tabs
 * have been open, a lock covers them instead (`overlay`), so the work is still there after the
 * fingerprint. At launch, or after sign-out, nothing is open yet and the unlock screen stands
 * alone (`unlockRoute`).
 */
export type LockView = {
  signIn: boolean;
  unlockRoute: boolean;
  tabs: boolean;
  overlay: boolean;
};

export function lockView(status: AuthStatus, opened: boolean): LockView {
  return {
    signIn: status === "signedOut" || status === "needsLockSetup",
    unlockRoute: status === "locked" && !opened,
    tabs: status === "unlocked" || (status === "locked" && opened),
    overlay: status === "locked" && opened,
  };
}

/** Whether the tabs have been open since sign-in: kept through a lock, dropped otherwise. */
export function nextOpened(status: AuthStatus, opened: boolean): boolean {
  if (status === "unlocked") return true;
  if (status === "locked") return opened;
  return false;
}
