import * as Sentry from "@sentry/react-native";
import { scrubBreadcrumb, scrubEvent } from "./scrub";

/**
 * Crash reporting (M2 #398 Phase 4) with Sentry. It is off until a build carries a Sentry DSN
 * (`EXPO_PUBLIC_SENTRY_DSN`, set by the Mobile build workflow), so local runs and builds without
 * one send nothing. Reports carry no signed-in person, no screenshots and no performance tracing,
 * and `scrub.ts` masks what is left before anything leaves the phone.
 */
export function crashReportingDsn(
  configured: string | undefined = process.env.EXPO_PUBLIC_SENTRY_DSN,
): string | null {
  const dsn = configured?.trim();
  return dsn && dsn.startsWith("https://") ? dsn : null;
}

export function startCrashReporting(): void {
  const dsn = crashReportingDsn();
  if (!dsn) return;
  Sentry.init({
    dsn,
    environment: process.env.EXPO_PUBLIC_APP_ENV ?? "development",
    sendDefaultPii: false,
    attachScreenshot: false,
    attachViewHierarchy: false,
    tracesSampleRate: 0,
    maxBreadcrumbs: 30,
    beforeSend: scrubEvent,
    beforeBreadcrumb: scrubBreadcrumb,
  });
}

/** Catches errors from the screens below the root, as well as native crashes. */
export const withCrashReporting = Sentry.wrap;
