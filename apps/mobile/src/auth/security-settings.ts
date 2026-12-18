import { useSyncExternalStore } from "react";
import {
  readHideInRecents,
  readLockAfterMinutes,
  saveHideInRecents,
  saveLockAfterMinutes,
} from "./secure-store";

/**
 * The phone's security settings on the profile page (phone app review, Phase 1, issues 11 and
 * 12): how long the app may sit in the background before it locks, and whether it hides in
 * recent apps everywhere. Kept on this phone across launches and sign-outs, like the light or
 * dark choice. Until they are read back at launch, the defaults hold.
 */

/** The lock times offered, in minutes. One minute stays the default (D2). */
export const LOCK_AFTER_CHOICES: readonly number[] = [1, 5, 15];
export const DEFAULT_LOCK_AFTER_MINUTES = 1;

/**
 * Whether the whole app hides in recent apps (and blocks screenshots) when nobody has chosen.
 * Off keeps the earlier behaviour: only Work and the decision screen are hidden.
 */
export const HIDE_IN_RECENTS_DEFAULT = false;

export type SecuritySettings = { lockAfterMinutes: number; hideInRecents: boolean };

/** A saved lock time that is no longer offered falls back to the nearest shorter one. */
export function lockMinutesFrom(saved: number | null): number {
  if (saved === null) return DEFAULT_LOCK_AFTER_MINUTES;
  const offered = LOCK_AFTER_CHOICES.filter((minutes) => minutes <= saved);
  return offered.length ? offered[offered.length - 1] : DEFAULT_LOCK_AFTER_MINUTES;
}

let settings: SecuritySettings = {
  lockAfterMinutes: DEFAULT_LOCK_AFTER_MINUTES,
  hideInRecents: HIDE_IN_RECENTS_DEFAULT,
};
const listeners = new Set<() => void>();

function set(next: Partial<SecuritySettings>) {
  const merged = { ...settings, ...next };
  if (
    merged.lockAfterMinutes === settings.lockAfterMinutes &&
    merged.hideInRecents === settings.hideInRecents
  ) {
    return;
  }
  settings = merged;
  for (const listener of listeners) listener();
}

export const securitySettings = {
  get: () => settings,
  /** Milliseconds in the background before the app locks. */
  lockAfterMs: () => settings.lockAfterMinutes * 60_000,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  /** Reads the saved settings at launch. Anything unreadable leaves the default. */
  async load(): Promise<void> {
    const [minutes, hide] = await Promise.all([
      readLockAfterMinutes().catch(() => null),
      readHideInRecents().catch(() => null),
    ]);
    set({
      lockAfterMinutes: lockMinutesFrom(minutes),
      hideInRecents: hide ?? HIDE_IN_RECENTS_DEFAULT,
    });
  },
  async pickLockAfter(minutes: number): Promise<void> {
    if (!LOCK_AFTER_CHOICES.includes(minutes)) return;
    set({ lockAfterMinutes: minutes });
    await saveLockAfterMinutes(minutes).catch(() => {
      // The choice still holds until the app is closed.
    });
  },
  async setHideInRecents(on: boolean): Promise<void> {
    set({ hideInRecents: on });
    await saveHideInRecents(on).catch(() => {});
  },
  /** For tests: back to the defaults. */
  reset() {
    settings = {
      lockAfterMinutes: DEFAULT_LOCK_AFTER_MINUTES,
      hideInRecents: HIDE_IN_RECENTS_DEFAULT,
    };
  },
};

export function useSecuritySettings(): SecuritySettings {
  return useSyncExternalStore(
    securitySettings.subscribe,
    securitySettings.get,
    securitySettings.get,
  );
}
