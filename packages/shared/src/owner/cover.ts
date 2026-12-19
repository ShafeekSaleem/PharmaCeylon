/**
 * Phone plan Phase 3 item 6: approval cover. An owner hands their approvals to a manager for set
 * dates while away (`/owner/approval-cover`). While it runs, the manager may also approve
 * requests they raised themselves at the covered branches; they already approve the rest there
 * by their role. Dates are pharmacy days, first and last included.
 */
export const APPROVAL_COVER_MAX_DAYS = 31;
/** How far ahead a cover may start. */
export const APPROVAL_COVER_MAX_AHEAD_DAYS = 90;

export type ApprovalCoverView = {
  id: string;
  grantor: { id: string; name: string };
  cover: { id: string; name: string };
  startsOn: string;
  endsOn: string;
  branches: { id: string; name: string }[];
  reason: string | null;
  state: "upcoming" | "running" | "ended";
  /** Ended early, by whom and when. */
  endedEarlyAt: string | null;
};

/** A manager who could cover, with the caller's branches where they are a manager. */
export type ApprovalCoverCandidate = {
  userId: string;
  name: string;
  branchIds: string[];
};

export type ApprovalCoverList = {
  todayKey: string;
  /** Covers the caller gave or was given, newest first; ended ones from the last 30 days. */
  covers: ApprovalCoverView[];
  /** Only for owners who may give cover (`tenant.approval_rules`); empty otherwise. */
  candidates: ApprovalCoverCandidate[];
  branches: { id: string; name: string }[];
};

export type CreateApprovalCover = {
  coverUserId: string;
  startsOn: string;
  endsOn: string;
  branchIds: string[];
  reason?: string;
};
