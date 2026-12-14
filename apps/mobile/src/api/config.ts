/**
 * Where the app finds the API.
 *
 * Set `EXPO_PUBLIC_API_BASE_URL` (in `.env` locally, or per build profile in EAS) to the API's
 * `/api/v1` root. Expo inlines `EXPO_PUBLIC_*` values at build time, so the variable has to be
 * read by its literal name. Without it, a development build talks to an API on the developer's
 * machine through the Android emulator's host alias.
 */
export const DEV_API_BASE_URL = "http://10.0.2.2:3001/api/v1";

export function resolveApiBaseUrl(
  configured: string | undefined = process.env.EXPO_PUBLIC_API_BASE_URL,
): string {
  const value = configured?.trim();
  return (value && value.length > 0 ? value : DEV_API_BASE_URL).replace(/\/+$/, "");
}

let serverWebUrl: string | null = null;
const webUrlListeners = new Set<() => void>();

/**
 * The web back office's address as the server gives it (`GET /mobile/app-status`, from its
 * `PUBLIC_WEB_URL`). Only an https address is kept, so a link can never open anything else.
 */
export function setServerWebUrl(value: string | null | undefined): void {
  const next = httpsOrigin(value);
  if (next === serverWebUrl) return;
  serverWebUrl = next;
  for (const listener of webUrlListeners) listener();
}

export function subscribeWebUrl(listener: () => void): () => void {
  webUrlListeners.add(listener);
  return () => webUrlListeners.delete(listener);
}

function httpsOrigin(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    return url.protocol === "https:" && !url.username && !url.password ? url.origin : null;
  } catch {
    return null;
  }
}

/**
 * The web back office, for "Open on the web" links to screens the app doesn't have: the build's
 * own `EXPO_PUBLIC_WEB_URL` when it has one, otherwise the address the server gave. `null` when
 * neither is known: the app then shows no web links.
 */
export function resolveWebBaseUrl(
  configured: string | undefined = process.env.EXPO_PUBLIC_WEB_URL,
  fromServer: string | null = serverWebUrl,
): string | null {
  const value = configured?.trim().replace(/\/+$/, "");
  return value && value.length > 0 ? value : fromServer;
}

/**
 * A web back office address for a path the API gave (a task's or alert's `href`), or `null`. Only
 * a path on the web back office is accepted, so a link can never open another site.
 */
export function webUrl(path: string | null | undefined, base = resolveWebBaseUrl()): string | null {
  if (!base || !path) return null;
  if (!path.startsWith("/") || path.startsWith("//")) return null;
  return `${base}${path}`;
}
