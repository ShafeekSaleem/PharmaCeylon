import type {
  OfflineAssignmentAuthorizeRequest,
  OfflineAssignmentView,
  OfflineCounterCardView,
  TerminalCounterView,
} from "@pharmaceylon/shared";
import { ApiError } from "@/lib/api-error";
import { apiJson } from "@/lib/auth-client";

/**
 * W6 #68 Phase C, revised D13: choosing the branch's offline counter from the web. The web only
 * *authorizes* one exact enrolled computer; nothing sells offline until someone signs in on that
 * computer and activates it there (P2), and replacing a counter that already holds the role also
 * waits for D11 clearance. Every call is scoped to the selected branch by `apiJson`'s header.
 */
export const offlineCounterApi = {
  view: () => apiJson<OfflineAssignmentView>("/terminals/offline-assignment"),
  /** W6 #68 Phase C: the nominated counter's readiness, staff and its own last report. */
  card: () => apiJson<OfflineCounterCardView>("/terminals/offline-counter"),
  authorize: (request: OfflineAssignmentAuthorizeRequest) =>
    apiJson<OfflineAssignmentView>(
      "/terminals/offline-assignment/authorizations",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
      },
    ),
  revoke: (authorizationId: string, reason: string) =>
    apiJson<OfflineAssignmentView>(
      `/terminals/offline-assignment/authorizations/${authorizationId}/revoke`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      },
    ),
};

export type Authorization = OfflineAssignmentView["authorizations"][number];

/** The authorization waiting for activation at its counter; the server keeps at most one. */
export const waitingAuthorization = (
  view: OfflineAssignmentView,
): Authorization | null =>
  view.authorizations.find((a) => a.status === "authorized") ?? null;

/**
 * Whether this person may authorize or revoke here: an owner, or a manager the owner delegated at
 * this branch. UX only — the API rechecks live authority. The server's rule also needs the
 * delegate to hold `tenant.management` at the branch; nobody without it reaches this page (the
 * counters list and the assignment view both refuse them), so a live delegation row is the only
 * thing left to check here.
 */
export function mayAuthorize(
  view: OfflineAssignmentView,
  userId: string | null | undefined,
  isOwner: boolean,
): boolean {
  if (isOwner) return true;
  if (!userId) return false;
  return view.delegations.some(
    (d) => d.revokedAt === null && d.managerUserId === userId,
  );
}

/** What a counter is to offline selling, read from its current key. */
export type OfflineRole = "offline_counter" | "waiting" | null;

export function offlineRole(
  counter: TerminalCounterView,
  view: OfflineAssignmentView | null,
): OfflineRole {
  const enrollmentId = counter.terminal?.enrollmentId ?? null;
  if (!view || !enrollmentId) return null;
  if (view.nomination?.enrollmentId === enrollmentId) return "offline_counter";
  if (waitingAuthorization(view)?.targetEnrollmentId === enrollmentId)
    return "waiting";
  return null;
}

/** The counter an enrollment is on now; null when that key is revoked or its computer retired. */
export const counterFor = (
  counters: readonly TerminalCounterView[],
  enrollmentId: string,
): TerminalCounterView | null =>
  counters.find((c) => c.terminal?.enrollmentId === enrollmentId) ?? null;

/** Why a counter can't be chosen as the offline counter; null when it can. */
export function chooseBlocker(
  counter: TerminalCounterView,
  view: OfflineAssignmentView,
): string | null {
  if (!counter.isActive || !counter.terminal)
    return "It has no computer enrolled.";
  if (!counter.terminal.enrollmentId)
    return "Its computer's key was revoked. Enroll it again first.";
  const role = offlineRole(counter, view);
  if (role === "offline_counter") return "It is already the offline counter.";
  if (role === "waiting") return "It is already waiting for activation.";
  return null;
}

const REFUSALS: Record<string, string> = {
  NOMINATION_VERSION_CHANGED:
    "The offline counter changed while you were choosing. Check the latest and try again.",
  OFFLINE_TARGET_ALREADY_NOMINATED:
    "That counter is already the offline counter.",
  OFFLINE_TARGET_INVALID:
    "That computer is no longer enrolled on a counter here. Reload the page and choose again.",
  OFFLINE_ASSIGNMENT_NOT_DELEGATED:
    "Only an owner, or a manager the owner has delegated at this branch, can choose the offline counter.",
  OFFLINE_ASSIGNMENT_OWNER_ONLY:
    "Only an owner, or a manager the owner has delegated at this branch, can choose the offline counter.",
};

/** A refusal in staff words; `stale` when the page's view is out of date and should be re-read. */
export function refusal(
  err: unknown,
  fallback: string,
): { text: string; stale: boolean } {
  const code = err instanceof ApiError ? err.code : null;
  if (code && REFUSALS[code])
    return {
      text: REFUSALS[code],
      stale:
        code === "NOMINATION_VERSION_CHANGED" ||
        code === "OFFLINE_TARGET_ALREADY_NOMINATED",
    };
  return {
    text: err instanceof Error && err.message ? err.message : fallback,
    stale: false,
  };
}
