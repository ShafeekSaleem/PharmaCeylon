// Keeps the free Render API awake (phone app review, Phase 0).
//
// Render's free plan stops a web service after about 15 minutes with no visitors. The API's
// alert scan and push sender run inside that process, so while it sleeps no push alert goes out.
// The "Keep API awake" workflow runs this every 10 minutes: it reads the API's public /health
// (which touches no database), and wakes the service if it had stopped.
//
// Settings, all optional, as repository variables:
//   KEEP_AWAKE_URL    the address to read; otherwise MOBILE_API_BASE_URL + "/health"
//   KEEP_AWAKE_HOURS  only check between these hours, like "6-23" (6 AM to 11 PM). Blank means
//                     the default, 2 PM to 2 AM, which keeps Neon's free database within its
//                     monthly compute hours; "all" checks around the clock. Outside the window
//                     the API may fall asleep, and push alerts wait until someone opens the app.
//   KEEP_AWAKE_TZ     the clock KEEP_AWAKE_HOURS is read in (default Asia/Colombo)

import { pathToFileURL } from "node:url";

export const DEFAULT_TIME_ZONE = "Asia/Colombo";

/** 2 PM to 2 AM on Sri Lanka's clock: 12 hours a day stays inside Neon's free 100 CU-hours. */
export const DEFAULT_HOURS = "14-2";

/** The address to read: KEEP_AWAKE_URL as given, else the app's API root + "/health". */
export function healthUrl({ keepAwakeUrl, apiBaseUrl } = {}) {
  const direct = keepAwakeUrl?.trim();
  if (direct) return direct;
  const base = apiBaseUrl?.trim().replace(/\/+$/, "");
  return base ? `${base}/health` : null;
}

/**
 * The hour window, or null for all day. "6-23" means from 6:00 up to 22:59; "22-6" wraps past
 * midnight. Anything else is refused, so a typo can't quietly switch the checks off.
 */
export function parseHours(spec) {
  const value = spec?.trim().toLowerCase();
  if (!value || value === "all") return null;
  const match = /^(\d{1,2})\s*-\s*(\d{1,2})$/.exec(value);
  if (!match) throw new Error(`KEEP_AWAKE_HOURS should look like "6-23" or "all", not "${spec}".`);
  const from = Number(match[1]);
  const to = Number(match[2]);
  if (from > 24 || to > 24 || from === to) {
    throw new Error(`KEEP_AWAKE_HOURS "${spec}" isn't a window of hours between 0 and 24.`);
  }
  return { from, to };
}

/** The hour (0 to 23) on the clock of `timeZone` at `date`. */
export function hourIn(date, timeZone = DEFAULT_TIME_ZONE) {
  const text = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    hourCycle: "h23",
    timeZone,
  }).format(date);
  return Number(text) % 24;
}

/** True when `date` falls inside the window (always true with no window). */
export function inAwakeHours(window, date, timeZone = DEFAULT_TIME_ZONE) {
  if (!window) return true;
  const hour = hourIn(date, timeZone);
  return window.from < window.to
    ? hour >= window.from && hour < window.to
    : hour >= window.from || hour < window.to;
}

/**
 * Reads the address once, waiting up to `timeoutMs` (a sleeping free service takes up to about a
 * minute to start), and tries again after `retryDelayMs` if it fails. Resolves the status code.
 */
export async function ping(url, { fetchImpl = fetch, attempts = 3, timeoutMs = 90_000, retryDelayMs = 10_000, sleep } = {}) {
  const wait = sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  let lastError = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetchImpl(url, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: { Accept: "application/json", "User-Agent": "pharmaceylon-keep-awake" },
      });
      if (response.ok) return response.status;
      lastError = new Error(`${url} answered ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    if (attempt < attempts) await wait(retryDelayMs);
  }
  throw lastError ?? new Error(`${url} did not answer`);
}

async function main() {
  const url = healthUrl({
    keepAwakeUrl: process.env.KEEP_AWAKE_URL,
    apiBaseUrl: process.env.MOBILE_API_BASE_URL,
  });
  if (!url) {
    console.log(
      "::warning::Nothing to check. Save the API's address as the repository variable MOBILE_API_BASE_URL (ending in /api/v1) or KEEP_AWAKE_URL.",
    );
    return;
  }
  const timeZone = process.env.KEEP_AWAKE_TZ?.trim() || DEFAULT_TIME_ZONE;
  const hours = process.env.KEEP_AWAKE_HOURS?.trim() || DEFAULT_HOURS;
  const window = parseHours(hours);
  const now = new Date();
  if (!inAwakeHours(window, now, timeZone)) {
    console.log(`Outside the awake hours (${hours}, ${timeZone}): not checking.`);
    return;
  }
  const started = Date.now();
  const status = await ping(url);
  console.log(`The API answered ${status} in ${Math.round((Date.now() - started) / 1000)} s.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => {
    console.error(`::error::The API didn't answer: ${error instanceof Error ? error.message : error}`);
    process.exit(1);
  });
}
