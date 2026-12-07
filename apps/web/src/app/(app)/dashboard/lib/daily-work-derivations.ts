import {
  DISPLAY_LOCALE,
  SALES_RECOVERY_DAILY_WORK_KINDS,
  type DailyWorkItem,
  type WorkCategory,
} from "@pharmaceylon/shared";

export type PriorityReasonTone =
  | "danger"
  | "warn"
  | "info"
  | "neutral"
  | "accent";

export type TaskStage =
  | "blocked"
  | "recovery"
  | "needs_preparation"
  | "pending_decision"
  | "ready";

export type PriorityReason = {
  label: string;
  tone: PriorityReasonTone;
};

const CATEGORY_LABELS: Record<WorkCategory, string> = {
  purchasing: "Purchasing",
  transfers: "Transfers",
  returns: "Supplier returns",
  stocktakes: "Stocktakes",
  counter: "Counter",
  inventory: "Stock safety",
  setup: "Getting started",
};

export function workCategoryLabel(category: WorkCategory): string {
  return CATEGORY_LABELS[category];
}

function formatOverdueDuration(
  dueAt: string,
  asOf: string,
  timezone: string,
): string {
  const due = new Date(dueAt).getTime();
  const now = new Date(asOf).getTime();
  const minutes = Math.max(0, Math.floor((now - due) / 60_000));
  if (minutes < 60) return `Overdue ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `Overdue ${hours}h`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "Overdue 1 day" : `Overdue ${days} days`;
}

function formatWaitingDuration(createdAt: string, asOf: string): string {
  const minutes = Math.max(
    0,
    Math.floor(
      (new Date(asOf).getTime() - new Date(createdAt).getTime()) / 60_000,
    ),
  );
  if (minutes < 1) return "Waiting 0 min";
  if (minutes < 60) return `Waiting ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return rem ? `Waiting ${hours}h ${String(rem).padStart(2, "0")}m` : `Waiting ${hours}h`;
}

function isDueToday(dueAt: string, asOf: string, timezone: string): boolean {
  const fmt = (iso: string) =>
    new Date(iso).toLocaleDateString(DISPLAY_LOCALE, {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
  return fmt(dueAt) === fmt(asOf);
}

function isDueLater(dueAt: string, asOf: string, timezone: string): boolean {
  return !isDueToday(dueAt, asOf, timezone) && new Date(dueAt) > new Date(asOf);
}

function recoveryReasonLabel(kind: DailyWorkItem["kind"]): string | null {
  if (kind === "sale_incident.review") return "Incident held";
  if (kind === "payment_recovery.review") return "Card payment held";
  if (kind === "collected_money.review") return "Collected money";
  if (kind === "offline_stock_case.review") return "Stock case open";
  if (kind === "offline_journal.review") return "Sync stopped";
  if (kind === "offline_permission.renew") return "Offline permission";
  if (kind === "offline_stock_case.resolve") return "Stock case open";
  return null;
}

/** Coloured priority reason pill (W11 spec derivation table). */
export function priorityReason(
  item: DailyWorkItem,
  asOf: string,
  timezone: string,
): PriorityReason {
  if (item.blocked) {
    return { label: "Approver needed", tone: "warn" };
  }
  if (item.overdue && item.dueAt) {
    return {
      label: formatOverdueDuration(item.dueAt, asOf, timezone),
      tone: "danger",
    };
  }
  // Onboarding steps (W8 #70) have no deadline or approver: say what they are.
  if (item.category === "setup") {
    return { label: "Setup step", tone: "neutral" };
  }
  const recovery = recoveryReasonLabel(item.kind);
  if (recovery) {
    return { label: recovery, tone: "danger" };
  }
  if (item.priority === 0) {
    return { label: "Urgent order", tone: "danger" };
  }
  if (item.where === "counter" || item.category === "counter") {
    return {
      label: formatWaitingDuration(item.createdAt, asOf),
      tone: "accent",
    };
  }
  if (item.approval) {
    return { label: "Decision needed", tone: "warn" };
  }
  if (item.dueAt && isDueToday(item.dueAt, asOf, timezone)) {
    return { label: "Due today", tone: "warn" };
  }
  if (item.dueAt && isDueLater(item.dueAt, asOf, timezone)) {
    const label = new Date(item.dueAt).toLocaleDateString(DISPLAY_LOCALE, {
      day: "numeric",
      month: "short",
      timeZone: timezone,
    });
    return { label: `Due ${label}`, tone: "info" };
  }
  return { label: "In progress", tone: "neutral" };
}

export function taskStage(item: DailyWorkItem): TaskStage {
  if (item.blocked) return "blocked";
  if (
    (SALES_RECOVERY_DAILY_WORK_KINDS as readonly string[]).includes(item.kind) ||
    item.kind === "offline_stock_case.review" ||
    item.kind === "offline_journal.review" ||
    item.kind === "offline_permission.renew"
  ) {
    return "recovery";
  }
  if (
    item.kind.endsWith(".draft") ||
    item.kind.endsWith(".prepare") ||
    item.status.includes("draft") ||
    item.status.includes("prepare")
  ) {
    return "needs_preparation";
  }
  if (item.approval || item.kind.endsWith(".approve")) {
    return "pending_decision";
  }
  return "ready";
}

export const TASK_STAGE_LABELS: Record<TaskStage, string> = {
  blocked: "Blocked",
  recovery: "Recovery",
  needs_preparation: "Needs preparation",
  pending_decision: "Pending decision",
  ready: "Ready to do",
};

/** Permission key shown in Needs my decision view (matches API actor checks). */
/** Self-approval blocked rows: who may approve at the branch (W11 blocked view). */
export function blockedUnblockLabel(
  item: DailyWorkItem,
  branchLabel: string,
): string {
  return `Another user · ${approvalPermissionKey(item.kind)} at ${branchLabel}`;
}

export const BLOCKED_REASON_LABEL = "Your request needs another approver.";

export function approvalPermissionKey(kind: DailyWorkItem["kind"]): string {
  if (kind.startsWith("purchase") || kind.startsWith("held_delivery") || kind.startsWith("prepared_receipt")) {
    return "purchasing.approve";
  }
  if (kind.startsWith("transfer.")) return "transfers.approve";
  if (kind.startsWith("goods_return")) return "returns.approve";
  if (kind.startsWith("stocktake")) return "stocktakes.approve";
  if (kind.startsWith("sale_refund")) return "sales.refund_approve";
  if (kind.startsWith("supplier_cash")) return "purchasing.approve";
  if (kind.startsWith("held_adjustment")) return "inventory.adjust";
  return "tenant.management";
}