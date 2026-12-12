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
