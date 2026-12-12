import type { AppStateStatus } from "react-native";

/**
 * How long the app may sit in the background before it asks for the phone's lock again (D2).
 * A quick switch to another app and back, such as reading a text, doesn't lock it.
 */
export const LOCK_AFTER_BACKGROUND_MS = 60_000;

/**
 * Watches the app going to the background and coming back, and calls `onLock` when it was away
 * for `lockAfterMs` or more. Android reports `background` once the app is out of sight.
 */
export function createBackgroundLock({
  onLock,
  now = Date.now,
  lockAfterMs = LOCK_AFTER_BACKGROUND_MS,
}: {
  onLock: () => void;
  now?: () => number;
  lockAfterMs?: number;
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
      if (away >= lockAfterMs) onLock();
    },
  };
}
