import { queryOptions } from "@tanstack/react-query";
import type { UserSession } from "@pharmaceylon/shared";
import type { ApiClient } from "./client";

/**
 * Phone phase 2: where this person is signed in, on the profile page. The same routes as the
 * web's Password & sign-in page: `GET /auth/me/sessions` (the caller's own live sessions:
 * browsers, counters and phones) and `DELETE /auth/me/sessions/:id` (sign one out; a counter's
 * also locks that counter). Neither is counter work, so a phone session may call both. Not kept
 * for offline: the list is read fresh each time the page opens.
 */

/** The list, and which row is this phone (`null` when the phone can't tell). */
export type MySessions = { sessions: UserSession[]; currentId: string | null };

export const sessionKeys = { mine: () => ["my-sessions"] as const };

/**
 * Reads the list with this phone's session id from either side of it. A refresh in between
 * rotates the session, so when the two differ the list is read once more; if they still differ
 * the phone marks nothing as current, and the page then offers no sign-outs (`sessionRows`).
 */
export async function fetchMySessions(
  client: ApiClient,
  currentSessionId: () => Promise<string | null>,
  signal?: AbortSignal,
): Promise<MySessions> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const before = await currentSessionId();
    const sessions = await client.get<UserSession[]>("/auth/me/sessions", {
      branchId: null,
      signal,
    });
    const after = await currentSessionId();
    if (before === after) return { sessions, currentId: after };
  }
  return {
    sessions: await client.get<UserSession[]>("/auth/me/sessions", { branchId: null, signal }),
    currentId: null,
  };
}

export function mySessionsQuery(client: ApiClient, currentSessionId: () => Promise<string | null>) {
  return queryOptions<MySessions>({
    queryKey: sessionKeys.mine(),
    queryFn: ({ signal }) => fetchMySessions(client, currentSessionId, signal),
    staleTime: 0,
  });
}

/** Thrown instead of signing out the session this phone is using. */
export class CurrentSessionError extends Error {
  constructor() {
    super("This phone can't be signed out from this list. Use Sign out below.");
  }
}

/**
 * Signs out other sessions, one at a time. This phone's own session is never sent: the id is
 * read again just before, since a refresh may have rotated it. Returns the ids that failed.
 */
export async function signOutSessions(
  client: ApiClient,
  ids: readonly string[],
  currentSessionId: () => Promise<string | null>,
): Promise<{ done: string[]; failed: string[] }> {
  const current = await currentSessionId();
  if (current === null || ids.includes(current)) throw new CurrentSessionError();
  const done: string[] = [];
  const failed: string[] = [];
  for (const id of ids) {
    try {
      await client.delete(`/auth/me/sessions/${encodeURIComponent(id)}`, { branchId: null });
      done.push(id);
    } catch {
      failed.push(id);
    }
  }
  return { done, failed };
}
