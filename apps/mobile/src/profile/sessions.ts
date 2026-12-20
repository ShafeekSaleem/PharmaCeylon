import { sessionLabel, type UserSession } from "@pharmaceylon/shared";
import { shellWords as words } from "../i18n/shell.words";
import { t } from "../i18n/words";
import { durationText } from "../ui/format";

/**
 * Phone phase 2: how the profile page lists where the person is signed in. This phone first,
 * marked "This phone" and with no Sign out (the page's own Sign out does that); then the others,
 * newest use first, each with Sign out, and "Sign out all others" when there are any.
 */

export type SessionRow = {
  id: string;
  /** "This phone", "Phone", "Chrome on Windows", "Counter 1 at Kandy". */
  title: string;
  /** "Active now", "Used 5 min ago", with what it is: "PharmaCeylon app", the IP. */
  detail: string;
  icon: "smartphone" | "monitor" | "shopping-cart";
  current: boolean;
  canSignOut: boolean;
};

/** Used within this long counts as "Active now": a session's last use is written on refresh. */
export const ACTIVE_NOW_MS = 2 * 60_000;

export function lastUsedText(session: UserSession, now: number = Date.now()): string {
  const at = Date.parse(session.lastUsedAt ?? session.createdAt);
  if (Number.isNaN(at)) return t(words.lastUseUnknown);
  const ago = now - at;
  return ago < ACTIVE_NOW_MS ? t(words.activeNow) : t(words.usedAgo, { time: durationText(ago) });
}

function what(session: UserSession): string | null {
  if (session.kind === "counter") return t(words.counterSessionName);
  if (session.kind === "phone") return t(words.phoneSessionName);
  return session.ipAddress;
}

/**
 * The rows. When the phone couldn't tell which session is its own (`currentId` null or not in
 * the list), nothing is marked and nothing can be signed out from here, so this phone can never
 * be signed out by mistake.
 */
export function sessionRows(
  sessions: readonly UserSession[],
  currentId: string | null,
  now: number = Date.now(),
): SessionRow[] {
  const known = currentId !== null && sessions.some((session) => session.id === currentId);
  const rows = sessions.map((session): SessionRow => {
    const current = known && session.id === currentId;
    return {
      id: session.id,
      // `sessionLabel` ("Chrome on Windows", "Counter 1 at Kandy") is the web's, in English.
      title: current ? t(words.thisPhone) : sessionLabel(session),
      detail: [lastUsedText(session, now), what(session)].filter(Boolean).join(" · "),
      icon:
        session.kind === "phone"
          ? "smartphone"
          : session.kind === "counter"
            ? "shopping-cart"
            : "monitor",
      current,
      canSignOut: known && !current,
    };
  });
  return [...rows.filter((row) => row.current), ...rows.filter((row) => !row.current)];
}

/** The sessions "Sign out all others" signs out. */
export function otherSessionIds(rows: readonly SessionRow[]): string[] {
  return rows.filter((row) => row.canSignOut).map((row) => row.id);
}

/** The line under the list after signing sessions out, when some didn't go. */
export function signOutProblem(failed: number): string | null {
  if (failed === 0) return null;
  return t(words.sessionsNotSignedOut, { count: failed });
}
