import {
  MOBILE_PLAY_STORE_URL,
  isOlderVersion,
  type MobileAppStatusView,
} from "@pharmaceylon/shared";
import type { ApiClient } from "../api/client";

/**
 * The update policy (M2 #398 Phase 4). The server names the oldest app version allowed to keep
 * working (`MOBILE_MIN_VERSION`); a phone below it shows "Update PharmaCeylon" instead of the app.
 * The check needs no sign-in. When it can't be made (no signal, server down), the app carries on,
 * so a phone with no connection can still open its offline copy.
 */
export const appStatusKey = ["app-status"] as const;

export function appStatusQuery(client: ApiClient) {
  return {
    queryKey: appStatusKey,
    queryFn: () => client.get<MobileAppStatusView>("/mobile/app-status"),
    staleTime: 60 * 60 * 1000,
    retry: false,
  } as const;
}

export function updateRequired(
  status: MobileAppStatusView | undefined,
  currentVersion: string | null | undefined,
): boolean {
  return Boolean(status && isOlderVersion(currentVersion, status.minimumVersion));
}

/** The Play Store app's own page for PharmaCeylon, and the web page if that can't open. */
export const PLAY_STORE_APP_URL = "market://details?id=com.pharmaceylon.app";
export { MOBILE_PLAY_STORE_URL };
