import { queryOptions } from "@tanstack/react-query";
import {
  ApiError,
  type DailyWorkAssigneeCandidate,
  type DailyWorkAuditHistoryEntry,
  type DailyWorkDoneResponse,
  type DailyWorkItem,
  type DailyWorkResponse,
  type DashboardSalesMetrics,
  type DashboardStockMetrics,
  type DashboardTodayBranches,
  type TerminalCounterView,
  type WorkFilter,
} from "@pharmaceylon/shared";
import { type ApiClient, isNetworkError } from "./client";

/**
 * The reads behind the Today and Daily work tabs (M2 #398 Phase 2), from the same endpoints the
 * web dashboard uses. Every `/dashboard` call names one branch in `x-branch-id`.
 */

/** How often the tab on screen reads again, like the web dashboard's minute refresh. */
export const LIVE_REFRESH_MS = 60_000;

/** Most rows `GET /dashboard/work` returns in one page. */
export const DAILY_WORK_PAGE_SIZE = 100;

export const dashboardKeys = {
  today: (mode: TodayMode, branchId: string) => ["today", mode, branchId] as const,
  /** All branches in one read (Phase 1): kept under "today" so the offline copy keeps it too. */
  todayAll: (branchIds: readonly string[]) => ["today", "all", branchIds.join(",")] as const,
  dailyWork: (scopeKey: string, filter: WorkFilter) => ["daily-work", scopeKey, filter] as const,
  /** Kept under the "daily-work" root so the offline copy keeps it with the list. */
  workDone: (branchId: string) => ["daily-work", "done", branchId] as const,
  workHistory: (branchId: string, itemId: string) => ["work-history", branchId, itemId] as const,
  workAssignees: (branchId: string, itemId: string) =>
    ["work-assignees", branchId, itemId] as const,
};

/**
 * `branch`: one branch picked, so sales come from `sales-metrics`, as on the web's branch
 * dashboard. `overview`: "All branches", so each branch's sales come from `performance-today`,
 * as on the web's All branches overview (owners and managers of two or more branches only).
 */
export type TodayMode = "branch" | "overview";

/** What one branch looks like today. A part is `null` when this person can't see it there. */
export type TodayBranchSnapshot = {
  branchId: string;
  sales: { total: number; count: number } | null;
  counters: TerminalCounterView[] | null;
  stock: DashboardStockMetrics | null;
  /**
   * Phone phase 2: the branch's sales targets and its month so far (`month`, `null` when not
   * read). Left out by older APIs and older kept copies, which hides the progress bars.
   */
  target?: TodayTarget;
  /** Parts that failed for a reason other than access, so the screen can say so. */
  failed: ("sales" | "counters" | "stock")[];
  asOf: string;
};

/** A branch's targets, each `null` when none is set, and its sales this month so far. */
export type TodayTarget = { daily: number | null; monthly: number | null; month: number | null };

type PerformanceToday = {
  sales: number;
  previousSales: number;
  completed: number;
  previousCompleted: number;
  dailyTarget?: number | null;
  asOf: string;
};

/** A refusal (no access, or not found) leaves a part out; nothing else is hidden. */
function isRefusal(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 403 || error.status === 404);
}

/**
 * Sales, counters and stock for one branch, read side by side. With no connection the whole read
 * fails, so the copy kept on the phone stays on screen; a part this person may not see is left out.
 */
export async function fetchBranchToday(
  client: ApiClient,
  branchId: string,
  mode: TodayMode,
  signal?: AbortSignal,
): Promise<TodayBranchSnapshot> {
  const options = { branchId, signal };
  const [sales, counters, stock] = await Promise.allSettled([
    mode === "overview"
      ? client.get<PerformanceToday>("/dashboard/performance-today", options).then((row) => ({
          total: row.sales,
          count: row.completed,
          target:
            row.dailyTarget === undefined
              ? undefined
              : { daily: row.dailyTarget, monthly: null, month: null },
        }))
      : client.get<DashboardSalesMetrics>("/dashboard/sales-metrics", options).then((row) => ({
          total: row.today.total,
          count: row.today.count,
          target: row.targets
            ? { daily: row.targets.daily, monthly: row.targets.monthly, month: row.month.total }
            : undefined,
        })),
    client.get<TerminalCounterView[]>("/terminals/counters", options),
    client.get<DashboardStockMetrics>("/dashboard/stock-metrics", options),
  ]);

  const results = { sales, counters, stock };
  const failed: TodayBranchSnapshot["failed"] = [];
  for (const [part, result] of Object.entries(results) as [
    keyof typeof results,
    PromiseSettledResult<unknown>,
  ][]) {
    if (result.status === "fulfilled") continue;
    if (isNetworkError(result.reason)) throw result.reason;
    if (!isRefusal(result.reason)) failed.push(part);
  }

  const sold = sales.status === "fulfilled" ? sales.value : null;
  return {
    branchId,
    sales: sold ? { total: sold.total, count: sold.count } : null,
    counters: counters.status === "fulfilled" ? counters.value : null,
    stock: stock.status === "fulfilled" ? stock.value : null,
    ...(sold?.target ? { target: sold.target } : {}),
    failed,
    asOf: new Date().toISOString(),
  };
}

export function todayBranchQuery(client: ApiClient, branchId: string, mode: TodayMode) {
  return queryOptions<TodayBranchSnapshot>({
    queryKey: dashboardKeys.today(mode, branchId),
    queryFn: ({ signal }) => fetchBranchToday(client, branchId, mode, signal),
  });
}

/** Every overview branch's Today, plus how many tasks each finished today. */
export type TodayOverview = {
  snapshots: TodayBranchSnapshot[];
  /** Tasks finished today per branch; a branch is missing when that count couldn't be read. */
  done: Record<string, number>;
};

/**
 * Phone app review, Phase 1 item 1: "All branches" in one read (`GET /dashboard/today/branches`)
 * instead of four reads per branch every minute. An API from before Phase 1 answers 404, so the
 * phone falls back to the old reads, one branch at a time, and nothing breaks while the two are
 * deployed at different times.
 */
export async function fetchTodayOverview(
  client: ApiClient,
  branchIds: readonly string[],
  via: string,
  signal?: AbortSignal,
): Promise<TodayOverview> {
  try {
    const result = await client.get<DashboardTodayBranches>("/dashboard/today/branches", {
      branchId: via,
      query: { branchIds: branchIds.join(",") },
      signal,
    });
    const byId = new Map(result.branches.map((row) => [row.branchId, row]));
    const snapshots: TodayBranchSnapshot[] = [];
    const done: Record<string, number> = {};
    for (const branchId of branchIds) {
      const row = byId.get(branchId);
      // A branch the server left out is one this person no longer sees in the overview.
      if (!row) continue;
      snapshots.push({
        branchId,
        sales: row.sales ? { total: row.sales.total, count: row.sales.count } : null,
        ...(row.sales ? targetOf(row.sales) : {}),
        counters: row.counters,
        stock: row.stock,
        failed: row.failed.filter(
          (part): part is TodayBranchSnapshot["failed"][number] => part !== "done",
        ),
        asOf: result.asOf,
      });
      if (row.doneCount !== null) done[branchId] = row.doneCount;
    }
    return { snapshots, done };
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 404)) throw error;
  }
  const [snapshots, doneRows] = await Promise.all([
    Promise.all(
      branchIds.map((branchId) => fetchBranchToday(client, branchId, "overview", signal)),
    ),
    Promise.allSettled(
      branchIds.map((branchId) =>
        client.get<DailyWorkDoneResponse>("/dashboard/work/done", { branchId, signal }),
      ),
    ),
  ]);
  const done: Record<string, number> = {};
  doneRows.forEach((row, index) => {
    if (row.status === "fulfilled") done[branchIds[index]!] = row.value.count;
  });
  return { snapshots, done };
}

/** The targets on one branch of `GET /dashboard/today/branches`; none from an older API. */
function targetOf(
  sales: NonNullable<DashboardTodayBranches["branches"][number]["sales"]>,
): { target?: TodayTarget } {
  if (sales.dailyTarget === undefined && sales.monthlyTarget === undefined) return {};
  return {
    target: {
      daily: sales.dailyTarget ?? null,
      monthly: sales.monthlyTarget ?? null,
      month: sales.monthTotal ?? null,
    },
  };
}

export function todayOverviewQuery(client: ApiClient, branchIds: readonly string[], via: string) {
  return queryOptions<TodayOverview>({
    queryKey: dashboardKeys.todayAll(branchIds),
    queryFn: ({ signal }) => fetchTodayOverview(client, branchIds, via, signal),
  });
}

/**
 * Where a Daily work list comes from: one branch, or every branch in the overview
 * (`scope=branches`, which still needs one of the person's branches in `x-branch-id`).
 */
export type WorkSource = { kind: "branch"; branchId: string } | { kind: "overview"; via: string };

export function workSourceKey(source: WorkSource): string {
  return source.kind === "overview" ? "overview" : source.branchId;
}

export function dailyWorkQuery(client: ApiClient, source: WorkSource, filter: WorkFilter) {
  return queryOptions<DailyWorkResponse>({
    queryKey: dashboardKeys.dailyWork(workSourceKey(source), filter),
    queryFn: ({ signal }) =>
      client.get<DailyWorkResponse>("/dashboard/work", {
        branchId: source.kind === "overview" ? source.via : source.branchId,
        query: {
          filter,
          page: 1,
          pageSize: DAILY_WORK_PAGE_SIZE,
          scope: source.kind === "overview" ? "branches" : undefined,
        },
        signal,
      }),
  });
}

/**
 * The branch the "All branches" Today read is sent through (`x-branch-id`), or `null` when Today
 * shows one branch. "All branches" has no picked branch, so it goes through the overview's own
 * branch, as Daily work does.
 */
export function overviewVia(source: WorkSource | null): string | null {
  return source?.kind === "overview" ? source.via : null;
}

/** The branch a task belongs to: overview rows carry their own, a branch list uses its own. */
export function itemBranchId(item: DailyWorkItem, source: WorkSource): string {
  if (item.branchId) return item.branchId;
  return source.kind === "branch" ? source.branchId : source.via;
}

export function workHistoryQuery(client: ApiClient, branchId: string, itemId: string) {
  return queryOptions<DailyWorkAuditHistoryEntry[]>({
    queryKey: dashboardKeys.workHistory(branchId, itemId),
    queryFn: ({ signal }) =>
      client.get<DailyWorkAuditHistoryEntry[]>(
        `/dashboard/work/${encodeURIComponent(itemId)}/history`,
        { branchId, signal },
      ),
  });
}

export function workAssigneesQuery(client: ApiClient, branchId: string, itemId: string) {
  return queryOptions<DailyWorkAssigneeCandidate[]>({
    queryKey: dashboardKeys.workAssignees(branchId, itemId),
    queryFn: ({ signal }) =>
      client.get<DailyWorkAssigneeCandidate[]>(
        `/dashboard/work/${encodeURIComponent(itemId)}/assignees`,
        { branchId, signal },
      ),
    staleTime: 0,
  });
}

/** What may go with an assignment (phone Work phase 2): a short note and a time it is due by. */
export type AssignExtras = { note?: string | null; dueAt?: string | null };

/**
 * Give the task to someone, or take it off them (`null`). Refused if someone changed it first.
 * The note and due time are sent only when given, so an undo can put the old ones back.
 */
export function assignWork(
  client: ApiClient,
  branchId: string,
  item: Pick<DailyWorkItem, "id" | "assignmentVersion">,
  assigneeId: string | null,
  extras: AssignExtras = {},
): Promise<DailyWorkItem> {
  const note = extras.note?.replace(/\s+/g, " ").trim();
  return client.put<DailyWorkItem>(
    `/dashboard/work/${encodeURIComponent(item.id)}/assignment`,
    {
      assigneeId,
      expectedVersion: item.assignmentVersion,
      ...(assigneeId && note ? { note } : {}),
      ...(assigneeId && extras.dueAt ? { dueAt: extras.dueAt } : {}),
    },
    { branchId },
  );
}

/** Mark the task urgent with a reason; the branch's managers are told. */
export function escalateWork(
  client: ApiClient,
  branchId: string,
  item: Pick<DailyWorkItem, "id" | "assignmentVersion">,
  reason: string,
): Promise<DailyWorkItem> {
  return client.post<DailyWorkItem>(
    `/dashboard/work/${encodeURIComponent(item.id)}/escalate`,
    { reason: reason.trim(), expectedVersion: item.assignmentVersion },
    { branchId },
  );
}

/**
 * Phase 3b, "Not now": hide a task from this person's own list until `until`
 * (`PUT /dashboard/work/:id/snooze`). Suggestions may be put away for a week.
 */
export function snoozeWork(
  client: ApiClient,
  branchId: string,
  itemId: string,
  until: Date,
): Promise<DailyWorkItem> {
  return client.put<DailyWorkItem>(
    `/dashboard/work/${encodeURIComponent(itemId)}/snooze`,
    { until: until.toISOString() },
    { branchId },
  );
}

/** The longest escalation reason the API accepts. */
export const ESCALATE_REASON_MAX = 500;

/** A write refused because someone else changed the task first (HTTP 409). */
export function isConflict(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409;
}

/**
 * Work list, phase 1 (17 Dec 2026): what was finished at one branch today, newest first, from the
 * audit trail (`GET /dashboard/work/done`). Under "All branches" the tab reads each branch.
 */
export function workDoneQuery(client: ApiClient, branchId: string) {
  return queryOptions<DailyWorkDoneResponse>({
    queryKey: dashboardKeys.workDone(branchId),
    queryFn: ({ signal }) =>
      client.get<DailyWorkDoneResponse>("/dashboard/work/done", { branchId, signal }),
  });
}
