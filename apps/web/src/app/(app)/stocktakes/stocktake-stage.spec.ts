import type { StocktakeListItem } from "./types";
import {
  areaLine,
  countedByLine,
  countedLine,
  matchesStocktakeStage,
  stageFromStatusParam,
  stocktakeNextStep,
  stocktakePeriodTotals,
  stocktakeStage,
  stocktakeStageCounts,
  waitsOnViewer,
} from "./stocktake-stage";

const NOW = new Date(2026, 11, 7, 12, 0, 0);
const reviewer = { canWrite: true, canReview: true, canApprove: true, canPost: true, canViewExpected: true };
const clerk = { canWrite: true, canReview: false, canApprove: false, canPost: false, canViewExpected: false };

function st(overrides: Partial<StocktakeListItem> = {}): StocktakeListItem {
  return {
    id: "s1",
    stocktakeNumber: "ST-1",
    status: "counting",
    scope: "cycle",
    movementMode: "continue_and_reconcile",
    blindCount: false,
    frozenAt: null,
    snapshotAt: null,
    scheduledFor: null,
    expectedCompletionAt: null,
    nearExpiryDays: null,
    title: "Vitamins",
    areaLabel: "Shelf A",
    notes: null,
    countedBy: "u1",
    reviewerId: null,
    approvedBy: null,
    postedBy: null,
    completedBy: null,
    startedAt: null,
    submittedAt: null,
    reviewStartedAt: null,
    approvedAt: null,
    postedAt: null,
    completedAt: null,
    createdAt: new Date(2026, 11, 5).toISOString(),
    updatedAt: new Date(2026, 11, 6).toISOString(),
    counter: { id: "u1", fullName: "Priya" },
    reviewer: null,
    approver: null,
    poster: null,
    completer: null,
    assignments: [],
    lines: [],
    postings: [],
    lineCount: 40,
    countedLineCount: 6,
    uncountedLineCount: 34,
    progressPct: 15,
    totalSnapshotQty: null,
    totalCountedQty: 0,
    varianceLineCount: 0,
    varianceUnitsIn: 0,
    varianceUnitsOut: 0,
    varianceUnitsNet: 0,
    varianceValueApprox: 0,
    permissions: clerk,
    ...overrides,
  };
}

const always = () => true;

describe("stages", () => {
  it("folds the review steps into one stage and posted with completed", () => {
    expect(["submitted", "under_review", "approved"].map((s) => stocktakeStage(s as never))).toEqual([
      "review",
      "review",
      "review",
    ]);
    expect(stocktakeStage("completed")).toBe("posted");
  });

  it("reads old status links", () => {
    expect(stageFromStatusParam("attention")).toBe("review");
    expect(stageFromStatusParam("under_review")).toBe("review");
    expect(stageFromStatusParam("counting")).toBe("counting");
    expect(stageFromStatusParam("nonsense")).toBeNull();
  });

  it("keeps open stocktakes from any date, posted ones from the period", () => {
    const never = () => false;
    expect(matchesStocktakeStage(st(), "all", never)).toBe(true);
    expect(matchesStocktakeStage(st({ status: "posted" }), "all", never)).toBe(false);
    expect(matchesStocktakeStage(st({ status: "posted" }), "posted", always)).toBe(true);
  });
});

describe("waiting on the viewer", () => {
  it("is the reviewer's move until approved, then the poster's", () => {
    expect(waitsOnViewer(st({ status: "submitted", permissions: reviewer }))).toBe(true);
    expect(waitsOnViewer(st({ status: "submitted", permissions: clerk }))).toBe(false);
    expect(waitsOnViewer(st({ status: "approved", permissions: { ...clerk, canPost: true } }))).toBe(true);
    expect(waitsOnViewer(st({ status: "submitted", permissions: reviewer, selfApprovalBlocked: true }))).toBe(false);
  });

  it("offers review, post, or says it waits on someone else", () => {
    expect(stocktakeNextStep(st({ status: "under_review", permissions: reviewer }), { canWrite: true })).toEqual({
      label: "Review differences",
      quiet: false,
    });
    expect(stocktakeNextStep(st({ status: "approved", permissions: reviewer }), { canWrite: true }).label).toBe(
      "Post the count",
    );
    expect(stocktakeNextStep(st({ status: "submitted" }), { canWrite: true })).toEqual({
      label: "Waiting for a reviewer",
      quiet: true,
    });
    expect(stocktakeNextStep(st({ status: "draft" }), { canWrite: true }).label).toBe("Finish and schedule");
    expect(stocktakeNextStep(st(), { canWrite: true }).label).toBe("View progress");
  });
});

describe("counts and lines", () => {
  it("notes the counting progress and the review queue", () => {
    const rows = [
      st(),
      st({ id: "2", status: "submitted", permissions: reviewer }),
      st({ id: "3", status: "scheduled", scheduledFor: new Date(2026, 11, 9).toISOString() }),
      st({ id: "4", status: "draft" }),
    ];
    const by = Object.fromEntries(
      stocktakeStageCounts(rows, { periodLabel: "This month", inPeriod: always }).map((c) => [c.stage, c]),
    );
    expect(by.counting.note).toBe("6 of 40 lines");
    expect(by.review).toMatchObject({ count: 1, note: "Needs you", tone: "late" });
    expect(by.scheduled.note).toBe("Next starts 9 Dec");
    expect(by.draft.note).toBe("Not scheduled");
    expect(by.posted.note).toBe("This month");
  });

  it("totals counts submitted in the period", () => {
    const rows = [
      st({ status: "submitted", submittedAt: "2026-12-06T10:00:00Z", varianceLineCount: 2, varianceUnitsNet: -1, varianceValueApprox: -68 }),
      st({ status: "cancelled", submittedAt: "2026-12-06T10:00:00Z", varianceLineCount: 5 }),
      st(),
    ];
    expect(stocktakePeriodTotals(rows, always)).toEqual({ submitted: 1, linesDiffer: 2, netUnits: -1, netValue: -68 });
  });

  it("describes the area, progress and who counts it", () => {
    expect(areaLine(st())).toBe("Shelf A · 40 lines");
    expect(countedLine(st({ status: "scheduled", countedLineCount: 0 })).text).toBe("Not started");
    expect(countedLine(st())).toEqual({ text: "6 of 40 lines", percent: 15 });
    const started = new Date(2026, 11, 7, 9, 10).toISOString();
    expect(countedByLine(st({ startedAt: started }), NOW)).toEqual({ who: "Priya", when: "Started today 09:10" });
    expect(countedByLine(st({ status: "draft" }), NOW).when).toBe("Created 5 Dec");
  });
});
