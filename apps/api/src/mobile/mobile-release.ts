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
  const webUrl = publicWebUrl(env.PUBLIC_WEB_URL);
  const raw = env.MOBILE_MIN_VERSION?.trim() ?? "";
  if (!raw) return { view: { minimumVersion: null, webUrl }, problems: [] };
  if (!isPlainVersion(raw)) {
    return {
      view: { minimumVersion: null, webUrl },
      problems: [
        "MOBILE_MIN_VERSION is not a version like 1.2.0, so no update is required",
      ],
    };
  }
  return { view: { minimumVersion: raw, webUrl }, problems: [] };
}

const LOCAL_HOSTS = new Set([
  "localhost",
  "127.0.0.1",
  "0.0.0.0",
  "::1",
  "[::1]",
]);

/**
 * The web back office's origin from `PUBLIC_WEB_URL`, which the phone uses for "Open on the web"
 * links when its build names no address. Only an https address that isn't this machine is given
 * out; anything else is `null`, and the phone then shows no web links.
 */
export function publicWebUrl(raw: string | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || LOCAL_HOSTS.has(url.hostname.toLowerCase()))
    return null;
  if (url.username || url.password) return null;
  return url.origin;
}
