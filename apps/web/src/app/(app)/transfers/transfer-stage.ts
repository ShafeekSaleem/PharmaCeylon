import { DISPLAY_LOCALE } from "@pharmaceylon/shared";
import type { TransferListItem, TransferStatus, TransferStatusFilter } from "./types";
import { isTransferOverdue, parseDateOnlyLocal, transferLineCount, transferReceivedLineCount } from "./utils";

/**
 * Transfers' stage pipeline (#205 Phase 4), the same shape as Purchasing's: every transfer is
 * in one stage, the stages are the list's filter, and lateness is its own column.
 */
export type TransferStage =
  | "awaiting_approval"
  | "ready_to_send"
  | "on_the_way"
  | "partly_received"
  | "received"
  | "cancelled";

export const TRANSFER_STAGES: ReadonlyArray<{
  stage: TransferStage;
  label: string;
  filter: TransferStatusFilter;
}> = [
  { stage: "awaiting_approval", label: "Awaiting approval", filter: "requested" },
  { stage: "ready_to_send", label: "Ready to send", filter: "approved" },
  { stage: "on_the_way", label: "On the way", filter: "in_transit" },
  { stage: "partly_received", label: "Partly received", filter: "partially_received" },
  { stage: "received", label: "Received", filter: "received" },
  { stage: "cancelled", label: "Cancelled or rejected", filter: "cancelled" },
];

const STAGE_OF: Record<TransferStatus, TransferStage> = {
  requested: "awaiting_approval",
  approved: "ready_to_send",
  in_transit: "on_the_way",
  partially_received: "partly_received",
  received: "received",
  rejected: "cancelled",
  cancelled: "cancelled",
};

export function transferStage(status: TransferStatus): TransferStage {
  return STAGE_OF[status];
}

export function transferStageLabel(stage: TransferStage): string {
  return TRANSFER_STAGES.find((s) => s.stage === stage)!.label;
}

/** The stage a status filter shows, or null for "all" and "overdue". */
export function transferStageForFilter(filter: TransferStatusFilter): TransferStage | null {
  if (filter === "rejected") return "cancelled";
  return TRANSFER_STAGES.find((s) => s.filter === filter)?.stage ?? null;
}

export type Direction = "in" | "out" | "other";

/** Coming in, going out, or (for an owner looking at another pair of branches) neither. */
export function transferDirection(
  row: Pick<TransferListItem, "fromBranchId" | "toBranchId">,
  branchId: string | null,
): Direction {
  if (branchId && row.toBranchId === branchId) return "in";
  if (branchId && row.fromBranchId === branchId) return "out";
  return "other";
}

export type DirectionTab = "all" | "in" | "out";

function isFinished(stage: TransferStage): boolean {
  return stage === "received" || stage === "cancelled";
}

/**
 * Whether a transfer belongs in the list. Open transfers always show whatever their date;
 * received and cancelled ones show for the chosen period. "overdue" is kept for old links.
 */
export function matchesTransferFilter(
  row: TransferListItem,
  filter: TransferStatusFilter,
  inPeriod: (row: TransferListItem) => boolean,
): boolean {
  const stage = transferStage(row.status);
  if (filter === "all") return isFinished(stage) ? inPeriod(row) : true;
  if (filter === "overdue") return isTransferOverdue(row);
  const wanted = transferStageForFilter(filter);
  if (!wanted) return false;
  return stage === wanted && (isFinished(stage) ? inPeriod(row) : true);
}

function startOfDay(d: Date): Date {
  const out = new Date(d);
  out.setHours(0, 0, 0, 0);
  return out;
}

function dayDiff(a: Date, b: Date): number {
  return Math.round((startOfDay(a).getTime() - startOfDay(b).getTime()) / 86_400_000);
}

function days(n: number): string {
  return `${n} ${n === 1 ? "day" : "days"}`;
}

/**
 * Under the expected date: "18 days late" while it is still out, "Due today", "In 2 days",
 * "On time" or "Arrived 3 days late" once received, nothing for a cancelled one.
 */
export function transferLateLine(
  row: Pick<TransferListItem, "status" | "expectedOn" | "receivedAt" | "updatedAt">,
  today: Date = new Date(),
): { text: string; late: boolean } | null {
  const stage = transferStage(row.status);
  if (stage === "cancelled") return null;
  const expected = parseDateOnlyLocal(row.expectedOn);
  if (!expected) return stage === "received" ? null : { text: "No date set", late: false };
  if (stage === "received") {
    const arrived = row.receivedAt ? new Date(row.receivedAt) : null;
    if (!arrived || Number.isNaN(arrived.getTime())) return null;
    const late = dayDiff(arrived, expected);
    return late > 0 ? { text: `Arrived ${days(late)} late`, late: false } : { text: "On time", late: false };
  }
  const late = dayDiff(today, expected);
  if (late > 0) return { text: `${days(late)} late`, late: true };
  if (late === 0) return { text: "Due today", late: false };
  return { text: `In ${days(-late)}`, late: false };
}

/** Units received at the destination against units on the transfer. */
export function transferReceivedLine(row: TransferListItem): { received: number; total: number; percent: number } {
  const total = transferLineCount(row.items);
  const received = Math.min(total, transferReceivedLineCount(row.items));
  const percent = total > 0 ? Math.round((received / total) * 100) : row.status === "received" ? 100 : 0;
  return { received, total, percent };
}

function shortDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(DISPLAY_LOCALE, { day: "numeric", month: "short" });
}

/** "Requested 17 Nov" under the transfer number. */
export function requestedLine(row: Pick<TransferListItem, "createdAt">): string {
  return `Requested ${shortDate(row.createdAt) ?? "—"}`;
}

/** The short name of a branch: "Negombo" for "Negombo — Beach Road". */
export function shortBranchName(name: string): string {
  return name.split(/\s+[—-]\s+/)[0] ?? name;
}

/** Under the route: "Going out · dispatched 18 Nov", "Coming in · asked by Nimal P.". */
export function routeLine(row: TransferListItem, direction: Direction): string {
  const lead = direction === "in" ? "Coming in" : direction === "out" ? "Going out" : "Between other branches";
  const stage = transferStage(row.status);
  let detail: string | null = null;
  // Sent on another branch's request: the person who asked is the one to name.
  if (stage === "awaiting_approval") detail = `asked by ${(row.stockRequest?.requester ?? row.requester).fullName}`;
  else if (stage === "ready_to_send") {
    const d = shortDate(row.approvedAt);
    detail = d ? `approved ${d}` : "approved";
  } else if (stage === "on_the_way" || stage === "partly_received") {
    const d = shortDate(row.dispatchedAt);
    detail = d ? `dispatched ${d}` : "dispatched";
  }
  return detail ? `${lead} · ${detail}` : lead;
}

export type StageCount = {
  stage: TransferStage;
  label: string;
  filter: TransferStatusFilter;
  count: number;
  note: string;
  tone: "late" | null;
};

/** Each stage with its count and one note, for the rows already narrowed to a direction. */
export function transferStageCounts(
  rows: ReadonlyArray<TransferListItem>,
  opts: { canApproveHere: (row: TransferListItem) => boolean; periodLabel: string; inPeriod: (row: TransferListItem) => boolean },
): StageCount[] {
  return TRANSFER_STAGES.map(({ stage, label, filter }) => {
    const inStage = rows.filter(
      (r) => transferStage(r.status) === stage && (isFinished(stage) ? opts.inPeriod(r) : true),
    );
    let note = "";
    let tone: StageCount["tone"] = null;
    if (stage === "awaiting_approval") {
      if (inStage.some(opts.canApproveHere)) {
        note = "Needs you";
        tone = "late";
      }
    } else if (stage === "ready_to_send") {
      if (inStage.length > 0) note = "Approved, not dispatched";
    } else if (stage === "on_the_way" || stage === "partly_received") {
      const late = inStage.filter(isTransferOverdue).length;
      if (late > 0) {
        note = `${late} past expected date`;
        tone = "late";
      }
    } else if (stage === "received") {
      note = opts.periodLabel;
    }
    return { stage, label, filter, count: inStage.length, note, tone };
  });
}

/** Units sent from and received at the branch, and transfers on the way, for the period. */
export function transferPeriodTotals(
  rows: ReadonlyArray<TransferListItem>,
  branchId: string | null,
  inPeriod: (row: TransferListItem) => boolean,
): { sent: number; received: number; onTheWay: number } {
  let sent = 0;
  let received = 0;
  let onTheWay = 0;
  for (const row of rows) {
    const stage = transferStage(row.status);
    if (stage === "on_the_way" || stage === "partly_received") onTheWay += 1;
    if (!inPeriod(row) || stage === "cancelled" || stage === "awaiting_approval" || stage === "ready_to_send") {
      continue;
    }
    const direction = transferDirection(row, branchId);
    if (direction === "out") sent += transferLineCount(row.items);
    if (direction === "in") received += transferReceivedLineCount(row.items);
  }
  return { sent, received, onTheWay };
}

export type TransferNextStep =
  | { kind: "open"; label: string }
  | { kind: "counter"; label: string };

/**
 * One next step per transfer. Approving happens at the sending branch. Dispatch and receipt
 * are physical: at a branch selling on PharmaCeylon POS they happen at the counter, so the
 * step says so instead of offering a web action.
 */
export function transferNextStep(
  row: TransferListItem,
  opts: { branchId: string | null; canApprove: boolean; canWrite: boolean; physicalOnWeb: boolean },
): TransferNextStep {
  const stage = transferStage(row.status);
  const direction = transferDirection(row, opts.branchId);
  if (stage === "awaiting_approval" && direction === "out" && opts.canApprove) {
    return { kind: "open", label: "Approve" };
  }
  if (stage === "ready_to_send" && direction === "out" && opts.canWrite) {
    return opts.physicalOnWeb ? { kind: "open", label: "Dispatch" } : { kind: "counter", label: "Dispatch at the counter" };
  }
  if ((stage === "on_the_way" || stage === "partly_received") && direction === "in" && opts.canWrite) {
    return opts.physicalOnWeb ? { kind: "open", label: "Receive" } : { kind: "counter", label: "Receive at the counter" };
  }
  if ((stage === "on_the_way" || stage === "partly_received") && direction === "out" && isTransferOverdue(row)) {
    return { kind: "open", label: `Chase ${shortBranchName(row.toBranch.name)}` };
  }
  return { kind: "open", label: "View" };
}
