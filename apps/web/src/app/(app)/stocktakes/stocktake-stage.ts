import { DISPLAY_LOCALE } from "@pharmaceylon/shared";
import type { StocktakeListItem, StocktakeStatus } from "./types";

/**
 * Stocktakes' stage pipeline (#205 Phase 4), the same shape as Purchasing and Transfers. The
 * review steps (submitted, under review, approved but not posted) are one stage, "Waiting for
 * review": to the person running the branch they are one queue.
 */
export type StocktakeStage = "draft" | "scheduled" | "counting" | "review" | "posted" | "cancelled";

export type StocktakeStageFilter = "all" | StocktakeStage;

export const STOCKTAKE_STAGES: ReadonlyArray<{ stage: StocktakeStage; label: string }> = [
  { stage: "draft", label: "Draft" },
  { stage: "scheduled", label: "Scheduled" },
  { stage: "counting", label: "Counting" },
  { stage: "review", label: "Waiting for review" },
  { stage: "posted", label: "Posted" },
  { stage: "cancelled", label: "Cancelled" },
];

const STAGE_OF: Record<StocktakeStatus, StocktakeStage> = {
  draft: "draft",
  scheduled: "scheduled",
  counting: "counting",
  submitted: "review",
  under_review: "review",
  approved: "review",
  posted: "posted",
  completed: "posted",
  cancelled: "cancelled",
};

export function stocktakeStage(status: StocktakeStatus): StocktakeStage {
  return STAGE_OF[status];
}

export function stocktakeStageLabel(stage: StocktakeStage): string {
  return STOCKTAKE_STAGES.find((s) => s.stage === stage)!.label;
}

/**
 * The stage an old `?status=` link meant. "attention" was the review queue plus unfinished
 * counts; it lands on the review stage, the part that waits on someone.
 */
export function stageFromStatusParam(param: string | null): StocktakeStageFilter | null {
  if (!param) return null;
  if (param === "all" || param === "active") return "all";
  if (param === "attention") return "review";
  if (STOCKTAKE_STAGES.some((s) => s.stage === param)) return param as StocktakeStage;
  if (param in STAGE_OF) return STAGE_OF[param as StocktakeStatus];
  return null;
}

function isFinished(stage: StocktakeStage): boolean {
  return stage === "posted" || stage === "cancelled";
}

/** The date a stocktake belongs to a period by: when it was posted, else when it was made. */
function periodDate(row: StocktakeListItem): string {
  return row.postedAt ?? row.completedAt ?? row.updatedAt ?? row.createdAt;
}

export function inPeriodBy(isInPeriod: (iso: string) => boolean): (row: StocktakeListItem) => boolean {
  return (row) => isInPeriod(periodDate(row));
}

/** Open stocktakes always show; posted and cancelled ones follow the period. */
export function matchesStocktakeStage(
  row: StocktakeListItem,
  filter: StocktakeStageFilter,
  inPeriod: (row: StocktakeListItem) => boolean,
): boolean {
  const stage = stocktakeStage(row.status);
  if (filter !== "all" && stage !== filter) return false;
  return isFinished(stage) ? inPeriod(row) : true;
}

/** Whether the viewer has the next move on a stocktake waiting for review. */
export function waitsOnViewer(row: StocktakeListItem): boolean {
  if (stocktakeStage(row.status) !== "review") return false;
  const p = row.permissions;
  if (!p || row.selfApprovalBlocked) return false;
  if (row.status === "approved") return p.canPost;
  return p.canReview || p.canApprove;
}

function shortDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(DISPLAY_LOCALE, { day: "numeric", month: "short" });
}

function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function timeOf(d: Date): string {
  return d.toLocaleTimeString(DISPLAY_LOCALE, { hour: "2-digit", minute: "2-digit", hour12: false });
}

export type StageCount = { stage: StocktakeStage; label: string; count: number; note: string; tone: "late" | null };

export function stocktakeStageCounts(
  rows: ReadonlyArray<StocktakeListItem>,
  opts: { periodLabel: string; inPeriod: (row: StocktakeListItem) => boolean },
): StageCount[] {
  return STOCKTAKE_STAGES.map(({ stage, label }) => {
    const inStage = rows.filter((r) => matchesStocktakeStage(r, stage, opts.inPeriod));
    let note = "";
    let tone: StageCount["tone"] = null;
    if (stage === "draft" && inStage.length > 0) note = "Not scheduled";
    if (stage === "scheduled") {
      const next = inStage
        .map((r) => r.scheduledFor)
        .filter((v): v is string => !!v)
        .sort()[0];
      const d = shortDate(next);
      if (d) note = `Next starts ${d}`;
    }
    if (stage === "counting" && inStage.length > 0) {
      const counted = inStage.reduce((n, r) => n + r.countedLineCount, 0);
      const total = inStage.reduce((n, r) => n + r.lineCount, 0);
      note = `${counted} of ${total} lines`;
    }
    if (stage === "review" && inStage.some(waitsOnViewer)) {
      note = "Needs you";
      tone = "late";
    }
    if (stage === "posted") note = opts.periodLabel;
    return { stage, label, count: inStage.length, note, tone };
  });
}

/** Counts submitted in the period, how many lines differ, and the net difference. */
export function stocktakePeriodTotals(
  rows: ReadonlyArray<StocktakeListItem>,
  isInPeriod: (iso: string) => boolean,
): { submitted: number; linesDiffer: number; netUnits: number; netValue: number | null } {
  let submitted = 0;
  let linesDiffer = 0;
  let netUnits = 0;
  let netValue: number | null = null;
  for (const row of rows) {
    if (!row.submittedAt || !isInPeriod(row.submittedAt) || row.status === "cancelled") continue;
    submitted += 1;
    linesDiffer += row.varianceLineCount ?? 0;
    netUnits += row.varianceUnitsNet ?? 0;
    if (row.varianceValueApprox != null) netValue = (netValue ?? 0) + row.varianceValueApprox;
  }
  return { submitted, linesDiffer, netUnits, netValue };
}

/** "Shelf A · 10 products". */
export function areaLine(row: StocktakeListItem): string {
  const products = row.lines.length > 0 ? new Set(row.lines.map((l) => l.productId)).size : 0;
  const what =
    products > 0
      ? `${products} product${products === 1 ? "" : "s"}`
      : `${row.lineCount} line${row.lineCount === 1 ? "" : "s"}`;
  return row.areaLabel ? `${row.areaLabel} · ${what}` : what;
}

/** "6 of 40 lines", or "Not started" before anything is counted. */
export function countedLine(row: StocktakeListItem): { text: string; percent: number } {
  const stage = stocktakeStage(row.status);
  if ((stage === "draft" || stage === "scheduled") && row.countedLineCount === 0) {
    return { text: "Not started", percent: 0 };
  }
  const percent = row.lineCount > 0 ? Math.round((row.countedLineCount / row.lineCount) * 100) : 0;
  return { text: `${row.countedLineCount} of ${row.lineCount} lines`, percent };
}

/** Who counts it, and the one date that matters for its stage. */
export function countedByLine(row: StocktakeListItem, now: Date = new Date()): { who: string; when: string } {
  const names = row.assignments.map((a) => a.user.fullName);
  const who = names.length > 0 ? names.join(", ") : row.counter?.fullName || "Not assigned";
  const stage = stocktakeStage(row.status);
  let when = `Created ${shortDate(row.createdAt) ?? "—"}`;
  if (stage === "scheduled" && row.scheduledFor) when = `Starts ${shortDate(row.scheduledFor)}`;
  if (stage === "counting" && row.startedAt) {
    const started = new Date(row.startedAt);
    when = isSameDay(started, now) ? `Started today ${timeOf(started)}` : `Started ${shortDate(row.startedAt)}`;
  }
  if (stage === "review" && row.submittedAt) when = `Submitted ${shortDate(row.submittedAt)}`;
  if (stage === "posted") {
    const d = shortDate(row.postedAt ?? row.completedAt);
    if (d) when = `Posted ${d}`;
  }
  if (stage === "cancelled") when = `Cancelled ${shortDate(row.updatedAt) ?? ""}`.trim();
  return { who, when };
}

export type NextStep = { label: string; quiet: boolean };

/** One next step per stocktake; every one opens the stocktake's workspace. */
export function stocktakeNextStep(row: StocktakeListItem, opts: { canWrite: boolean }): NextStep {
  const stage = stocktakeStage(row.status);
  if (stage === "review" && waitsOnViewer(row)) {
    return { label: row.status === "approved" ? "Post the count" : "Review differences", quiet: false };
  }
  if (stage === "review") return { label: "Waiting for a reviewer", quiet: true };
  if (stage === "draft" && opts.canWrite) return { label: "Finish and schedule", quiet: false };
  if (stage === "counting") return { label: "View progress", quiet: false };
  return { label: "View", quiet: false };
}
