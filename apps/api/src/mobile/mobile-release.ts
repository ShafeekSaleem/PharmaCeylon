import { isPlainVersion, type MobileAppStatusView } from "@pharmaceylon/shared";

type Env = Readonly<Record<string, string | undefined>>;

/**
 * M2 #398 Phase 4: the phone app's update policy, from the server's configuration. Set
 * `MOBILE_MIN_VERSION` (a version like 1.2.0) when an older app must stop working, for example
 * after a change it can't handle; phones below it show "Update PharmaCeylon". Unset, or set to
 * something that isn't a plain version, the answer is `null` and nobody is locked out.
 */
export function readMobileAppStatus(env: Env): {
  view: MobileAppStatusView;
  problems: string[];
} {
  const raw = env.MOBILE_MIN_VERSION?.trim() ?? "";
  if (!raw) return { view: { minimumVersion: null }, problems: [] };
  if (!isPlainVersion(raw)) {
    return {
      view: { minimumVersion: null },
      problems: [
        "MOBILE_MIN_VERSION is not a version like 1.2.0, so no update is required",
      ],
    };
  }
  return { view: { minimumVersion: raw }, problems: [] };
}
