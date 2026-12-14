import { apiJson } from "./auth-client";
import {
  getBranchId,
  loadStoredSession,
  persistUser,
  setBranchId,
} from "./auth-session";
import type { AuthUser } from "./auth-types";

/** OB1 D2: the practice pharmacy, a separate sample workspace for trying things safely. */
export type PracticeView = {
  inPractice: boolean;
  pharmacyName: string;
  canManage: boolean;
  practice: null | {
    id: string;
    name: string;
    status: "seeding" | "ready" | "failed";
    createdAt: string;
    createdByName: string | null;
    usedBy: number;
    products: number;
    customers: number;
  };
};

/** Practice workspaces have a `practice-` tenant code, so the shell knows without asking. */
export function isPracticeUser(
  user: Pick<AuthUser, "tenantCode"> | null | undefined,
): boolean {
  return !!user?.tenantCode?.startsWith("practice-");
}

const post = (path: string, method = "POST") =>
  apiJson<{ user: AuthUser | null; nextPath?: string; view?: PracticeView }>(
    path,
    { method },
  );

/** The real branch someone was on when they opened the practice, to come back to it. */
const BRANCH_BEFORE_PRACTICE = "pharmaceylon_branch_before_practice";

/**
 * Opening, leaving, resetting from inside and deleting from inside all swap the session: the
 * new user is stored, a branch of the workspace now open is selected (the one they left, when
 * coming back), and the page reloaded so every cached figure belongs to that workspace.
 */
function switchTo(user: AuthUser | null, nextPath: string) {
  if (!user) return false;
  const branches = user.branchRoles.map((r) => r.branchId);
  let branchId = branches[0] ?? null;
  try {
    if (isPracticeUser(user)) {
      // Only when coming from the real pharmacy; a reset inside keeps the earlier answer.
      const current = getBranchId();
      if (current && !isPracticeUser(loadStoredSession().user))
        localStorage.setItem(BRANCH_BEFORE_PRACTICE, current);
    } else {
      const before = localStorage.getItem(BRANCH_BEFORE_PRACTICE);
      if (before && branches.includes(before)) branchId = before;
      localStorage.removeItem(BRANCH_BEFORE_PRACTICE);
    }
  } catch {
    // Storage unavailable: the first branch is fine.
  }
  persistUser(user);
  setBranchId(branchId);
  window.location.assign(nextPath);
  return true;
}

export const practiceApi = {
  view: () => apiJson<PracticeView>("/auth/practice"),
  create: () => apiJson<PracticeView>("/auth/practice", { method: "POST" }),
  async enter() {
    const res = await post("/auth/practice/enter");
    switchTo(res.user, res.nextPath ?? "/dashboard");
  },
  async leave() {
    const res = await post("/auth/practice/leave");
    switchTo(res.user, res.nextPath ?? "/get-started");
  },
  /** Returns the new view when the caller stayed where they were. */
  async reset(): Promise<PracticeView | null> {
    const res = await post("/auth/practice/reset");
    if (switchTo(res.user, "/practice")) return null;
    return res.view ?? null;
  },
  async remove(): Promise<void> {
    const res = await post("/auth/practice", "DELETE");
    switchTo(res.user, "/get-started");
  },
};
