/**
 * Phone plan Phase 3 item 3: who is working (`GET /owner/team`). Signing someone out of every
 * device is the web's Users › Sign out everywhere (`POST /admin/users/:id/force-logout`).
 */
export type OwnerTeamCounter = {
  counterId: string;
  counterName: string;
  /** Signed in at this counter now. */
  people: { userId: string; name: string; since: string }[];
};

export type OwnerTeamMember = {
  userId: string;
  name: string;
  /** Their roles at this branch, as the pharmacy names them. */
  roles: string[];
  /** The counter they are signed in at now, if any. */
  atCounter: string | null;
  /** Browsers and phones still signed in as them (counters not counted). */
  devices: number;
  /** Whether the caller may sign them out of every device: `users.manage` here, never
   *  themselves, and an owner only by another owner. */
  canSignOut: boolean;
};

export type OwnerTeamInvitation = {
  id: string;
  name: string;
  roles: string[];
  invitedAt: string;
  expiresAt: string;
};

export type OwnerTeamBranch = {
  branchId: string;
  name: string;
  counters: OwnerTeamCounter[];
  members: OwnerTeamMember[];
  /** Invited and not joined yet. */
  invitations: OwnerTeamInvitation[];
};

export type OwnerTeam = { asOf: string; branches: OwnerTeamBranch[] };
