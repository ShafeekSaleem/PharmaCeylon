/**
 * M2 #398 Phase 4: GET `/mobile/app-status`, the update policy for the PharmaCeylon phone app, read
 * from the server's configuration (`MOBILE_MIN_VERSION`). A phone older than `minimumVersion`
 * shows "Update PharmaCeylon" with a Play Store button instead of the app. `null` means every
 * version may keep working.
 */
export type MobileAppStatusView = Readonly<{
  minimumVersion: string | null;
  /**
   * The web back office's address (the server's `PUBLIC_WEB_URL`), for the app's "Open on the
   * web" links when the build itself names none. `null` when it isn't an https address. Older
   * servers leave it out.
   */
  webUrl?: string | null;
}>;

/** The Play Store page of the Android app (package com.pharmaceylon.app). */
export const MOBILE_PLAY_STORE_URL =
  "https://play.google.com/store/apps/details?id=com.pharmaceylon.app";

const PLAIN_VERSION = /^(\d+)\.(\d+)\.(\d+)$/;

/** `true` for a version like 1.4.2; the phone app's versions have no pre-release part. */
export function isPlainVersion(version: string): boolean {
  return PLAIN_VERSION.test(version);
}

/**
 * Whether `current` is older than `minimum`. Unreadable versions never lock anyone out: a phone
 * whose version can't be read, or a minimum that isn't a plain version, counts as up to date.
 */
export function isOlderVersion(current: string | null | undefined, minimum: string | null): boolean {
  const a = current ? PLAIN_VERSION.exec(current.trim()) : null;
  const b = minimum ? PLAIN_VERSION.exec(minimum.trim()) : null;
  if (!a || !b) return false;
  for (let part = 1; part <= 3; part++) {
    const diff = Number(a[part]) - Number(b[part]);
    if (diff !== 0) return diff < 0;
  }
  return false;
}
