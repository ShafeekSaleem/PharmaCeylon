import {
  type DailyWorkBranchSummary,
  type DailyWorkResponse,
  TERMINAL_CHECK_IN_INTERVAL_MS,
  type TerminalCounterView,
} from "@pharmaceylon/shared";
import type { TodayBranchSnapshot } from "../api/dashboard";
import { t } from "../i18n/words";
import { durationText } from "../ui/format";
import { todayWords as words } from "./today.words";

/**
 * What the Today tab shows (M2 #398 Phase 2), worked out from the reads in `api/dashboard.ts`
 * with the web dashboard's own rules, so the phone and the web never disagree.
 */

/**
 * A counter with someone signed in that hasn't checked in for this long may be offline or
 * switched off. The web's Counters settings and dashboard use the same 10 minutes.
 */
export const QUIET_AFTER_MS = 10 * TERMINAL_CHECK_IN_INTERVAL_MS;

export type CounterSummary = {
  /** Active counters with a shift open on their till. */
  open: number;
  /** Active counters. */
  total: number;
  /** Signed in but silent for `QUIET_AFTER_MS` or more. */
  offline: { label: string; forMs: number }[];
};

export function summarizeCounters(
  counters: readonly TerminalCounterView[],
  now: number = Date.now(),
): CounterSummary {
  const active = counters.filter((counter) => counter.isActive);
  const offline: CounterSummary["offline"] = [];
  for (const counter of active) {
    const seen = counter.terminal?.lastSeenAt ?? null;
    if (counter.terminal?.enrollmentId && counter.terminal.hasOpenSession && seen !== null) {
      const forMs = now - seen;
      if (forMs >= QUIET_AFTER_MS) offline.push({ label: counter.label, forMs });
    }
  }
  return {
    open: active.filter((counter) => counter.openShift !== null).length,
    total: active.length,
    offline,
  };
}

/** Daily work counts for one branch: all tasks, and those past their deadline. */
export type TaskCounts = { all: number; overdue: number };

/**
 * Task counts per branch from a Daily work answer: the overview lists each branch; a single
 * branch's answer counts that branch. A branch the overview couldn't load has none.
 */
export function taskCountsByBranch(
  work: DailyWorkResponse | undefined,
  branchId: string | null,
): Map<string, TaskCounts> {
  const counts = new Map<string, TaskCounts>();
  if (!work) return counts;
  if (work.branches) {
    for (const row of work.branches as DailyWorkBranchSummary[]) {
      if (row.status === "ok") {
        counts.set(row.branchId, { all: row.counts.all, overdue: row.counts.overdue });
      }
    }
  } else if (branchId) {
    counts.set(branchId, { all: work.counts.all, overdue: work.counts.overdue });
  }
  return counts;
}

export type IssueTone = "warn" | "danger";
/**
 * A chip under a branch. `kind` says what it is about, so a tap can open the right tab (Dec 17):
 * low stock opens Stock on the Low (or Out) chip, overdue tasks open Daily work on Overdue, both
 * for that branch. A quiet counter has no tab on the phone; it opens the web's Counters page.
 */
export type BranchIssue =
  | { tone: IssueTone; text: string; kind: "counter" }
  | { tone: IssueTone; text: string; kind: "stock"; stockChip: "low" | "out" }
  | { tone: IssueTone; text: string; kind: "tasks" };

/** The chips under a branch: quiet counters and low stock in amber, overdue tasks in red. */
export function branchIssues(
  counters: CounterSummary | null,
  stock: { low: number; out: number } | null,
  tasks: TaskCounts | undefined,
): BranchIssue[] {
  const issues: BranchIssue[] = [];
  for (const counter of counters?.offline ?? []) {
    issues.push({
      tone: "warn",
      text: t(words.counterOffline, {
        counter: counter.label,
        duration: durationText(counter.forMs),
      }),
      kind: "counter",
    });
  }
  const short = stock ? stock.low + stock.out : 0;
  if (stock && short > 0) {
    issues.push({
      tone: "warn",
      text: t(words.lowStock, { count: short }),
      kind: "stock",
      // Out of stock alone opens the Out chip; otherwise Low, which most of them are.
      stockChip: stock.low === 0 ? "out" : "low",
    });
  }
  if (tasks && tasks.overdue > 0) {
    issues.push({
      tone: "danger",
      text: t(words.tasksOverdue, { count: tasks.overdue }),
      kind: "tasks",
    });
  }
  return issues;
}

/** The web page a quiet counter's chip opens. */
export const COUNTERS_WEB_PATH = "/settings/counters";

export type IssueRoute =
  | { pathname: "/stock"; params: { branch: string; chip: "low" | "out" } }
  | { pathname: "/daily-work"; params: { branch: string; filter: "overdue" } };

/**
 * Where a branch chip goes on the phone: the tab, and the branch and filter it opens on. `null`
 * when the phone has no page for it (a quiet counter) or the tab isn't shown to this person.
 */
export function issueRoute(
  issue: BranchIssue,
  branchId: string,
  tabs: readonly string[],
): IssueRoute | null {
  if (issue.kind === "stock") {
    if (!tabs.includes("stock")) return null;
    return { pathname: "/stock", params: { branch: branchId, chip: issue.stockChip } };
  }
  if (issue.kind === "tasks") {
    return { pathname: "/daily-work", params: { branch: branchId, filter: "overdue" } };
  }
  return null;
}

export type TodayTotals = {
  total: number;
  count: number;
  /** Branches whose sales loaded. */
  reporting: number;
  branches: number;
  /** Total divided by sales, or `null` before the first sale. */
  average: number | null;
  /** `null` when no counters could be read at any branch. */
  counters: { open: number; total: number } | null;
};

export function todayTotals(
  snapshots: readonly (TodayBranchSnapshot | undefined)[],
  branches: number,
  now: number = Date.now(),
): TodayTotals {
  let total = 0;
  let count = 0;
  let reporting = 0;
  let countersOpen = 0;
  let countersTotal = 0;
  let countersSeen = false;
  for (const snapshot of snapshots) {
    if (snapshot?.sales) {
      total += snapshot.sales.total;
      count += snapshot.sales.count;
      reporting += 1;
    }
    if (snapshot?.counters) {
      const summary = summarizeCounters(snapshot.counters, now);
      countersOpen += summary.open;
      countersTotal += summary.total;
      countersSeen = true;
    }
  }
  return {
    total,
    count,
    reporting,
    branches,
    average: count > 0 ? total / count : null,
    counters: countersSeen ? { open: countersOpen, total: countersTotal } : null,
  };
}

/** A branch's share of the day's sales, as a whole percent (0 when nothing is sold yet). */
export function salesShare(branchTotal: number, total: number): number {
  if (total <= 0 || branchTotal <= 0) return 0;
  return Math.round((branchTotal / total) * 100);
}

/** The line under the big number: "18 sales · 2 of 3 branches reporting". */
export function salesLine(totals: TodayTotals, overview: boolean): string {
  const sales = t(words.salesCount, { count: totals.count });
  if (!overview) return sales;
  const reporting = t(words.branchesReporting, {
    reporting: totals.reporting,
    count: totals.branches,
  });
  return `${sales} · ${reporting}`;
}
