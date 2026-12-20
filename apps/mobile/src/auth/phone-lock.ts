import * as LocalAuthentication from "expo-local-authentication";
import { Linking } from "react-native";
import { shellWords } from "../i18n/shell.words";
import { t } from "../i18n/words";

/**
 * The phone's own lock, used as the app's lock (M2 #398, D2): fingerprint or face, with the
 * phone's PIN, pattern or password as the way in when those aren't set up or don't match.
 * Android draws the prompt itself; the app only asks for it and learns whether it passed.
 */
export type PhoneCheckResult =
  | { ok: true }
  | { ok: false; reason: "cancelled" | "noScreenLock" | "failed"; message: string };

export const NO_SCREEN_LOCK_MESSAGE =
  "This phone has no screen lock. Set a fingerprint, face or PIN in the phone's settings, then try again.";

/** Whether the phone has any screen lock at all: a PIN, pattern, password, fingerprint or face. */
export async function phoneHasScreenLock(): Promise<boolean> {
  const level = await LocalAuthentication.getEnrolledLevelAsync();
  return level !== LocalAuthentication.SecurityLevel.NONE;
}

export async function checkWithPhone(promptMessage: string): Promise<PhoneCheckResult> {
  if (!(await phoneHasScreenLock())) {
    return { ok: false, reason: "noScreenLock", message: NO_SCREEN_LOCK_MESSAGE };
  }
  const result = await LocalAuthentication.authenticateAsync({
    promptMessage,
    cancelLabel: t(shellWords.cancel),
    disableDeviceFallback: false,
  });
  if (result.success) return { ok: true };
  if (
    result.error === "user_cancel" ||
    result.error === "system_cancel" ||
    result.error === "app_cancel"
  ) {
    return { ok: false, reason: "cancelled", message: "" };
  }
  if (result.error === "lockout") {
    return {
      ok: false,
      reason: "failed",
      message: "Too many tries. Unlock your phone with its PIN first, then try again.",
    };
  }
  if (result.error === "not_enrolled" || result.error === "passcode_not_set") {
    return { ok: false, reason: "noScreenLock", message: NO_SCREEN_LOCK_MESSAGE };
  }
  return {
    ok: false,
    reason: "failed",
    message: "The phone couldn't confirm it's you. Try again.",
  };
}

/** Opens Android's security settings, where a screen lock is set up. */
export async function openScreenLockSettings(): Promise<void> {
  try {
    await Linking.sendIntent("android.settings.SECURITY_SETTINGS");
  } catch {
    await Linking.openSettings();
  }
}
