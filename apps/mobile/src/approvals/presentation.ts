import { ApiError, type DailyWorkItem } from "@pharmaceylon/shared";
import { isNetworkError, isTimeoutError } from "../api/client";
import { itemBranchId, type WorkSource } from "../api/dashboard";
import { type Phrase, t } from "../i18n/words";
import { durationText, formatMoney } from "../ui/format";
import { decideWords as words } from "./decide.words";
import {
  DECISION_KINDS,
  type DecisionKind,
  type DecisionTarget,
  entityIdOf,
  isDecisionKind,
  KIND_WORDS,
  NoLongerWaitingError,
} from "./decisions";

/** The chips on the Approvals tab: everything, or one kind. */
export type ApprovalChip = "all" | DecisionKind;

export const APPROVAL_CHIPS: { chip: ApprovalChip; readonly label: string }[] = [
  {
    chip: "all",
    get label() {
      return t(words.chipAll);
    },
  },
  ...DECISION_KINDS.map((kind) => ({
    chip: kind,
    get label() {
      return KIND_WORDS[kind].chip;
    },
  })),
];

/** A task waiting longer than this shows its wait in amber. */
export const LONG_WAIT_MS = 24 * 60 * 60 * 1000;

export type ApprovalRow = { item: DailyWorkItem; target: DecisionTarget };

/**
 * The approvals in a Daily work list, split into the ones the phone decides and a count of the
 * others (counter reports and the like), which stay on the web.
 */
export function splitApprovals(
  items: DailyWorkItem[],
  source: WorkSource,
): { rows: ApprovalRow[]; webOnly: number } {
  const rows: ApprovalRow[] = [];
  let webOnly = 0;
  for (const item of items) {
    if (!item.approval) continue;
    if (!isDecisionKind(item.kind)) {
      webOnly += 1;
      continue;
    }
    rows.push({
      item,
      target: {
        kind: item.kind,
        entityId: entityIdOf(item.id),
        branchId: itemBranchId(item, source),
      },
    });
  }
  return { rows, webOnly };
}

export function chipCounts(rows: ApprovalRow[]): Record<ApprovalChip, number> {
  const counts = Object.fromEntries(APPROVAL_CHIPS.map(({ chip }) => [chip, 0])) as Record<
    ApprovalChip,
    number
  >;
  for (const row of rows) {
    counts.all += 1;
    counts[row.target.kind] += 1;
  }
  return counts;
}

export function filterRows(rows: ApprovalRow[], chip: ApprovalChip): ApprovalRow[] {
  return chip === "all" ? rows : rows.filter((row) => row.target.kind === chip);
}

/** "Waiting 3 h"; `long` once it has waited a day. */
export function waitingText(
  createdAt: string,
  now: number = Date.now(),
): { text: string; long: boolean } {
  const waited = now - new Date(createdAt).getTime();
  return {
    text: t(words.waiting, { duration: durationText(waited) }),
    long: waited >= LONG_WAIT_MS,
  };
}

/** "3 waiting · oldest 1 day", or "Nothing waiting". */
export function waitingSummary(rows: ApprovalRow[], now: number = Date.now()): string {
  if (!rows.length) return t(words.nothingWaiting);
  const oldest = Math.min(...rows.map((row) => new Date(row.item.createdAt).getTime()));
  return t(words.waitingSummary, { count: rows.length, duration: durationText(now - oldest) });
}

/** How many of the rows have waited a day or more, for the amber pill at the top. */
export function longWaitCount(rows: ApprovalRow[], now: number = Date.now()): number {
  return rows.filter((row) => waitingText(row.item.createdAt, now).long).length;
}

const AMOUNT_PART = /\s*·\s*LKR\s+(-?\d[\d,]*(?:\.\d+)?)\s*$/;
const UNITS_PART = /\s*·\s*(\d+)\s+units\b/;

/**
 * The figure on the right of an approval row (Dec 15): the money for a refund or a supplier
 * payout (the list already carries it in the row's details), the units for a write-off, or
 * `null` for kinds whose list row has no figure (purchase orders, transfers, stocktakes). The
 * decision screen still shows everything.
 */
export function approvalFigure(item: Pick<DailyWorkItem, "detail" | "kind">): string | null {
  const money = AMOUNT_PART.exec(item.detail ?? "");
  if (money) {
    const value = Number(money[1]!.replace(/,/g, ""));
    if (Number.isFinite(value)) return formatMoney(value);
  }
  if (item.kind === "held_adjustment.approve") {
    const units = UNITS_PART.exec(item.detail ?? "");
    if (units) return t(words.units, { count: Number(units[1]) });
  }
  return null;
}

/** The row's details without the figure already shown on the right. */
export function approvalDetail(item: Pick<DailyWorkItem, "detail" | "title" | "kind">): string {
  let text = (item.detail || item.title).trim();
  if (approvalFigure(item)) {
    text = text.replace(AMOUNT_PART, "");
    if (item.kind === "held_adjustment.approve") text = text.replace(UNITS_PART, "");
  }
  return text.trim();
}

/** Who raised it and where, for the row's second line: "Nimal · Galle Fort". */
export function approvalWho(
  item: Pick<DailyWorkItem, "requester" | "branchName">,
  showBranch: boolean,
): string {
  const who = item.requester?.name?.trim().split(/\s+/)[0];
  return [who, showBranch ? item.branchName : null].filter(Boolean).join(" · ");
}

/** "2 more approvals are on the web." for kinds the phone doesn't decide. */
export function webOnlyText(count: number): string | null {
  if (count <= 0) return null;
  return t(words.webOnly, { count });
}

/**
 * The reasons offered on Reject, from the mockup. "Other" needs a note. The chip shows in the
 * phone's language (`rejectReasonLabel`); the reason sent stays in English, as the person who
 * raised it reads it on the web, which is in English.
 */
export const REJECT_REASONS = ["Amount is wrong", "Not needed", "Call me first", "Other"] as const;
export type RejectChoice = (typeof REJECT_REASONS)[number];

const REJECT_REASON_WORDS: Record<RejectChoice, Phrase> = {
  "Amount is wrong": words.reasonAmountWrong,
  "Not needed": words.reasonNotNeeded,
  "Call me first": words.reasonCallMe,
  Other: words.reasonOther,
};

/** A reject reason's chip, in the phone's language. */
export function rejectReasonLabel(choice: RejectChoice): string {
  return t(REJECT_REASON_WORDS[choice]);
}

/** Longest reason the server takes (`REJECT_REASON_MAX`, and the write-off reason). */
export const REJECT_REASON_MAX = 300;

/** The reason sent with Reject: the chip, plus the note when there is one. */
export function rejectReasonText(choice: RejectChoice | null, note: string): string | null {
  const extra = note.trim();
  if (!choice) return null;
  if (choice === "Other") return extra ? extra.slice(0, REJECT_REASON_MAX) : null;
  return (extra ? `${choice}: ${extra}` : choice).slice(0, REJECT_REASON_MAX);
}

/**
 * Whether the phone should offer Approve: not when this person raised the document and their
 * role may not approve its own (the tenant's self-approval rule). The server checks this too.
 */
export function mayApproveOwn(
  meId: string | null | undefined,
  raisedById: string | null | undefined,
  canSelfApprove: boolean,
): boolean {
  if (!meId || !raisedById || meId !== raisedById) return true;
  return canSelfApprove;
}

/** In English; `decisionErrorMessage` gives it in the phone's language. */
export const CHANGED_MESSAGE = words.changed.en;

/** In English; `decisionErrorMessage` gives it in the phone's language. */
export const TIMED_OUT_MESSAGE = words.timedOut.en;

/** What to say when a decision is refused or can't be sent. */
export function decisionErrorMessage(error: unknown): string {
  if (error instanceof NoLongerWaitingError) return error.message;
  // The server may have taken a decision that timed out (Phase 0), so it is read again first.
  if (isTimeoutError(error)) return t(words.timedOut);
  if (isNetworkError(error)) return t(words.noConnectionDecided);
  if (error instanceof ApiError) {
    if (error.status === 409) return t(words.changed);
    if (error.message) return error.message;
  }
  if (error instanceof Error && error.message) return error.message;
  return t(words.didntGoThrough);
}

/** A refusal that means the document moved on, so the screen should read it again. */
export function shouldReload(error: unknown): boolean {
  return (
    (error instanceof ApiError && (error.status === 409 || error.status === 400)) ||
    isTimeoutError(error)
  );
}
