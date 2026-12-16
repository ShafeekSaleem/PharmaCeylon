import { notificationHeadline, notificationSummary } from "@pharmaceylon/shared";

type Row = {
  title: string;
  message: string | null;
  entityType: string | null;
  metadata: unknown;
  branch?: { name: string } | null;
};

/**
 * M2 #398 (Dec 15): the phone's one-line words for a notification, next to the stored title and
 * message the web and the critical email use. `headline` leaves out the branch (the phone shows
 * it on its own); `summary` is one short line, or null. See `notification-summary.ts` in shared.
 */
export function phoneWords(row: Row): { headline: string; summary: string | null } {
  return { headline: notificationHeadline(row), summary: notificationSummary(row) };
}
