import { formatDisplayDateTime, type UserSession } from "@pharmaceylon/shared";

// The rows and their names are shared with the phone's profile page (phone phase 2).
export { deviceLabel, sessionLabel, type UserSession } from "@pharmaceylon/shared";

/** Last activity, then the IP for browsers, "PharmaCeylon POS" for counters or the app for phones. */
export function sessionHint(session: UserSession): string {
  const when = `Last active ${formatDisplayDateTime(session.lastUsedAt ?? session.createdAt)}`;
  if (session.kind === "counter") return `${when} · PharmaCeylon POS`;
  if (session.kind === "phone") return `${when} · PharmaCeylon app`;
  return session.ipAddress ? `${when} · ${session.ipAddress}` : when;
}
