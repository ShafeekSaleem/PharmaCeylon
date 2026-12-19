import type { DashboardStockMetrics } from "./dashboard";
import type { TerminalCounterView } from "./terminal-enrollment";

/**
 * Phone app review, Phase 1 item 1: the Today tab's "All branches" view in one read.
 *
 * `GET /dashboard/today/branches` gives, for each branch in the owner/manager overview, the same
 * parts the phone used to read one by one: sales (from `performance-today`), counters, stock and
 * how many tasks were finished today. Each part follows the same permission at that branch as its
 * own endpoint, and a part the caller may not see there is `null`.
 */
export const TODAY_BRANCH_PARTS = ["sales", "counters", "stock", "done"] as const;
export type TodayBranchPart = (typeof TODAY_BRANCH_PARTS)[number];

/** Most branches one read covers. */
export const TODAY_BRANCHES_MAX = 50;

export type DashboardTodayBranch = {
  branchId: string;
  sales: {
    total: number;
    count: number;
    /**
     * Phone Today (phase 2), left out by older APIs: the branch's daily and monthly targets
     * (`null` with none set), and its sales this month so far on the same rules as `total`
     * (`null` when there is no monthly target, as it is only read for one).
     */
    dailyTarget?: number | null;
    monthlyTarget?: number | null;
    monthTotal?: number | null;
  } | null;
  counters: TerminalCounterView[] | null;
  stock: DashboardStockMetrics | null;
  /** Tasks finished today at this branch, as `GET /dashboard/work/done` counts them. */
  doneCount: number | null;
  /** Parts that failed for a reason other than access, so the phone can say so. */
  failed: TodayBranchPart[];
};

export type DashboardTodayBranches = {
  asOf: string;
  branches: DashboardTodayBranch[];
};
