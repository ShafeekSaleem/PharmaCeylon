import type { DailyWorkResponse, TerminalCounterView } from "@pharmaceylon/shared";
import overviewFixture from "../../../../packages/shared/fixtures/daily-work-w11-escalate-snooze-overview.json";
import type { TodayBranchSnapshot } from "../api/dashboard";
import { setCurrentLanguage } from "../i18n/words";
import {
  branchIssues,
  issueRoute,
  QUIET_AFTER_MS,
  salesLine,
  salesShare,
  summarizeCounters,
  taskCountsByBranch,
  todayTotals,
} from "./summary";

const NOW = Date.parse("2026-12-12T09:00:00.000Z");

function counter(
  label: string,
  opts: { open?: boolean; active?: boolean; session?: boolean; seenAgoMs?: number | null } = {},
): TerminalCounterView {
  const seen = opts.seenAgoMs === undefined ? 30_000 : opts.seenAgoMs;
  return {
    registerId: label,
    tillId: label,
    label,
    isActive: opts.active ?? true,
    hasHistory: true,
    hasOpenShift: Boolean(opts.open),
    openShift: opts.open
      ? { shiftId: "s", shiftNumber: "S-1", openedAt: NOW, staffUserId: "u", staffName: null }
      : null,
    terminal: {
      terminalId: label,
      label,
      enrollmentId: "e",
      enrolledAt: NOW,
      lastSeenAt: seen === null ? null : NOW - seen,
      appVersion: "1.0.0",
      hasOpenSession: opts.session ?? Boolean(opts.open),
      offlineGrantExpiresAt: null,
    },
  } as unknown as TerminalCounterView;
}

const snapshot = (
  branchId: string,
  sales: { total: number; count: number } | null,
  counters: TerminalCounterView[] | null = null,
): TodayBranchSnapshot => ({
  branchId,
  sales,
  counters,
  stock: null,
  failed: [],
  asOf: new Date(NOW).toISOString(),
});

describe("Today summary (M2 #398 Phase 2)", () => {
  it("counts open counters and finds signed-in counters that went quiet", () => {
    const summary = summarizeCounters(
      [
        counter("Counter 1", { open: true }),
        counter("Counter 2", { open: true, seenAgoMs: 35 * 60_000 }),
        counter("Counter 3"),
        counter("Old counter", { active: false, open: true }),
      ],
      NOW,
    );
    expect(summary).toEqual({
      open: 2,
      total: 3,
      offline: [{ label: "Counter 2", forMs: 35 * 60_000 }],
    });
  });

  it("uses the web's ten minutes before calling a counter quiet", () => {
    expect(QUIET_AFTER_MS).toBe(600_000);
    const justUnder = counter("C", { open: true, seenAgoMs: QUIET_AFTER_MS - 1 });
    const never = counter("D", { open: true, seenAgoMs: null });
    expect(summarizeCounters([justUnder, never], NOW).offline).toEqual([]);
  });

  it("adds up the day across branches, skipping branches whose sales it can't see", () => {
    const totals = todayTotals(
      [
        snapshot("b1", { total: 100_000, count: 12 }, [counter("A", { open: true })]),
        snapshot("b2", { total: 42_300, count: 6 }, [counter("B"), counter("C", { open: true })]),
        snapshot("b3", null),
        undefined,
      ],
      4,
      NOW,
    );
    expect(totals).toMatchObject({
      total: 142_300,
      count: 18,
      reporting: 2,
      branches: 4,
      counters: { open: 2, total: 3 },
    });
    expect(totals.average).toBeCloseTo(7905.56, 2);
    expect(salesLine(totals, true)).toBe("18 sales · 2 of 4 branches reporting");
    expect(salesLine(totals, false)).toBe("18 sales");
  });

  it("has no average before the first sale, and no counters when none could be read", () => {
    const totals = todayTotals([snapshot("b1", { total: 0, count: 0 })], 1, NOW);
    expect(totals.average).toBeNull();
    expect(totals.counters).toBeNull();
    expect(salesShare(0, 0)).toBe(0);
    expect(salesShare(25, 100)).toBe(25);
  });

  it("reads task counts per branch from the overview, leaving out branches that failed", () => {
    const work = overviewFixture.overview as unknown as DailyWorkResponse;
    const counts = taskCountsByBranch(work, null);
    expect(counts.get("00000000-0000-4000-8000-0000000000c1")).toEqual({ all: 2, overdue: 0 });
    expect(counts.get("00000000-0000-4000-8000-0000000000c2")).toEqual({ all: 1, overdue: 0 });
    for (const row of work.branches ?? []) {
      if (row.status === "error") expect(counts.has(row.branchId)).toBe(false);
    }
  });

  it("reads a single branch's counts from its own answer", () => {
    const work = { counts: { all: 7, overdue: 2 } } as unknown as DailyWorkResponse;
    expect(taskCountsByBranch(work, "b1").get("b1")).toEqual({ all: 7, overdue: 2 });
    expect(taskCountsByBranch(undefined, "b1").size).toBe(0);
  });

  it("writes the branch chips from the mockups", () => {
    const counters = summarizeCounters(
      [counter("Counter 2", { open: true, seenAgoMs: 35 * 60_000 })],
      NOW,
    );
    expect(branchIssues(counters, { low: 10, out: 4 }, { all: 5, overdue: 1 })).toEqual([
      { tone: "warn", text: "Counter 2 offline · 35 min", kind: "counter" },
      { tone: "warn", text: "Low stock · 14 items", kind: "stock", stockChip: "low" },
      { tone: "danger", text: "1 task overdue", kind: "tasks" },
    ]);
    expect(branchIssues(null, { low: 0, out: 0 }, { all: 3, overdue: 0 })).toEqual([]);
  });

  it("opens the Out chip when every short item is out", () => {
    expect(branchIssues(null, { low: 0, out: 2 }, undefined)).toEqual([
      { tone: "warn", text: "Low stock · 2 items", kind: "stock", stockChip: "out" },
    ]);
  });

  it("writes the chips and the sales line in the chosen language (Phase 4 item 1)", () => {
    setCurrentLanguage("si");
    try {
      expect(branchIssues(null, { low: 1, out: 0 }, { all: 2, overdue: 3 })).toEqual([
        { tone: "warn", text: "තොග අඩුයි · අයිතම 1", kind: "stock", stockChip: "low" },
        { tone: "danger", text: "කාර්ය 3ක් ප්‍රමාදයි", kind: "tasks" },
      ]);
    } finally {
      setCurrentLanguage("en");
    }
    setCurrentLanguage("ta");
    try {
      const totals = todayTotals([], 3);
      expect(salesLine({ ...totals, count: 1, reporting: 2 }, true)).toBe(
        "1 விற்பனை · 3 கிளைகளில் 2 தரவு அனுப்பியுள்ளன",
      );
    } finally {
      setCurrentLanguage("en");
    }
  });
});

describe("issueRoute", () => {
  const tabs = ["today", "work", "stock", "alerts"];
  const lowStock = {
    tone: "warn",
    text: "Low stock · 3 items",
    kind: "stock",
    stockChip: "low",
  } as const;

  it("opens Stock on the right chip for that branch", () => {
    expect(issueRoute(lowStock, "b1", tabs)).toEqual({
      pathname: "/stock",
      params: { branch: "b1", chip: "low" },
    });
  });

  it("opens Daily work on Overdue for that branch", () => {
    const overdue = { tone: "danger", text: "2 tasks overdue", kind: "tasks" } as const;
    expect(issueRoute(overdue, "b2", tabs)).toEqual({
      pathname: "/daily-work",
      params: { branch: "b2", filter: "overdue" },
    });
  });

  it("goes nowhere on the phone for a quiet counter, or Stock someone can't see", () => {
    const quiet = { tone: "warn", text: "Counter 1 offline", kind: "counter" } as const;
    expect(issueRoute(quiet, "b1", tabs)).toBeNull();
    expect(issueRoute(lowStock, "b1", ["today", "work", "alerts"])).toBeNull();
  });
});
