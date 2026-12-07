import { DISPLAY_LOCALE } from "@pharmaceylon/shared";
import type { PoStatus, PoStatusFilter, PurchaseOrderListItem } from "./types";
import {
  parseDateOnlyLocal,
  poEstimatedValue,
  poLineCount,
  receivedPercent,
  receivedQtyTotal,
} from "./utils";

/**
 * Purchasing's stage pipeline (#205 Phase 4): every order is in exactly one stage, the stages are
 * the list's filter, and lateness is its own column rather than a second status.
 */
export type PoStage =
  | "draft"
  | "awaiting_approval"
  | "with_supplier"
  | "partly_received"
  | "received"
  | "closed";

export const PO_STAGES: ReadonlyArray<{ stage: PoStage; label: string; filter: PoStatusFilter }> = [
  { stage: "draft", label: "Draft", filter: "draft" },
  { stage: "awaiting_approval", label: "Awaiting approval", filter: "pending_approval" },
  { stage: "with_supplier", label: "With supplier", filter: "issued" },
  { stage: "partly_received", label: "Partly received", filter: "partially_received" },
  { stage: "received", label: "Received", filter: "received" },
  { stage: "closed", label: "Cancelled or closed short", filter: "closed" },
];

const STAGE_OF: Record<PoStatus, PoStage> = {
  draft: "draft",
  pending_approval: "awaiting_approval",
  issued: "with_supplier",
  partially_received: "partly_received",
  received: "received",
  short_closed: "closed",
  cancelled: "closed",
};

export function poStage(status: PoStatus): PoStage {
  return STAGE_OF[status];
}

export function stageLabel(stage: PoStage): string {
  return PO_STAGES.find((s) => s.stage === stage)!.label;
}

/** The stage a status filter shows, or null when it isn't one stage ("all", "overdue", "receivable", a raw status). */
export function stageForFilter(filter: PoStatusFilter): PoStage | null {
  if (filter === "cancelled" || filter === "short_closed") return "closed";
  return PO_STAGES.find((s) => s.filter === filter)?.stage ?? null;
}

function startOfDay(d: Date): Date {
  const out = new Date(d);
  out.setHours(0, 0, 0, 0);
  return out;
}

/** Whole days an order still with the supplier is past its expected date; 0 when not late. */
export function daysLate(
  row: Pick<PurchaseOrderListItem, "status" | "expectedOn">,
  today: Date = new Date(),
): number {
  const stage = poStage(row.status);
  if (stage !== "with_supplier" && stage !== "partly_received") return 0;
  const expected = parseDateOnlyLocal(row.expectedOn);
  if (!expected) return 0;
  const diff = Math.round((startOfDay(today).getTime() - startOfDay(expected).getTime()) / 86_400_000);
  return Math.max(0, diff);
}

/** "5 days late", "Due today", "Due in 3 days", or null when nothing is outstanding. */
export function lateLine(
  row: Pick<PurchaseOrderListItem, "status" | "expectedOn">,
  today: Date = new Date(),
): { text: string; late: boolean } | null {
  const stage = poStage(row.status);
  if (stage !== "with_supplier" && stage !== "partly_received") return null;
  const expected = parseDateOnlyLocal(row.expectedOn);
  if (!expected) return { text: "No date agreed", late: false };
  const late = daysLate(row, today);
  if (late > 0) return { text: `${late} ${late === 1 ? "day" : "days"} late`, late: true };
  const ahead = Math.round((startOfDay(expected).getTime() - startOfDay(today).getTime()) / 86_400_000);
  if (ahead === 0) return { text: "Due today", late: false };
  return { text: `Due in ${ahead} ${ahead === 1 ? "day" : "days"}`, late: false };
}

/** "120 of 240 units": good units booked in against units ordered. */
export function receivedLine(row: PurchaseOrderListItem): { received: number; ordered: number; percent: number } {
  const ordered = poLineCount(row.items);
  const received = Math.min(ordered, receivedQtyTotal(row));
  const percent =
    ordered > 0 ? Math.round((received / ordered) * 100) : row.status === "received" ? 100 : 0;
  return { received, ordered, percent };
}

export type StageCount = { stage: PoStage; label: string; filter: PoStatusFilter; count: number; note: string; tone: "late" | "warn" | null };

/**
 * Each stage with its count and one note: drafts left more than a week, approvals waiting on
 * the viewer, late orders with the supplier, and what the received count covers.
 */
export function stageCounts(
  rows: ReadonlyArray<PurchaseOrderListItem>,
  opts: { canApprove: boolean; receivedLabel: string; inPeriod: (row: PurchaseOrderListItem) => boolean },
  today: Date = new Date(),
): StageCount[] {
  const weekAgo = startOfDay(today).getTime() - 7 * 86_400_000;
  return PO_STAGES.map(({ stage, label, filter }) => {
    const inStage = rows.filter(
      (r) => poStage(r.status) === stage && (stage === "received" || stage === "closed" ? opts.inPeriod(r) : true),
    );
    const count = inStage.length;
    let note = "";
    let tone: StageCount["tone"] = null;
    if (stage === "draft") {
      const old = inStage.filter((r) => new Date(r.createdAt).getTime() < weekAgo).length;
      if (old > 0) {
        note = `${old} older than a week`;
        tone = "warn";
      }
    } else if (stage === "awaiting_approval") {
      if (count > 0 && opts.canApprove) {
        note = "Needs you";
        tone = "late";
      }
    } else if (stage === "with_supplier" || stage === "partly_received") {
      const late = inStage.filter((r) => daysLate(r, today) > 0).length;
      if (late > 0) {
        note = `${late} late`;
        tone = "late";
      }
    } else {
      note = opts.receivedLabel;
    }
    return { stage, label, filter, count, note, tone };
  });
}

/** The supplier with the most late orders, for the header's one alert line. */
export function worstLateSupplier(
  rows: ReadonlyArray<PurchaseOrderListItem>,
  today: Date = new Date(),
): { id: string; name: string; late: number } | null {
  const bySupplier = new Map<string, { id: string; name: string; late: number }>();
  for (const row of rows) {
    if (daysLate(row, today) <= 0) continue;
    const entry = bySupplier.get(row.supplier.id) ?? { id: row.supplier.id, name: row.supplier.name, late: 0 };
    entry.late += 1;
    bySupplier.set(row.supplier.id, entry);
  }
  let worst: { id: string; name: string; late: number } | null = null;
  for (const entry of bySupplier.values()) {
    if (!worst || entry.late > worst.late || (entry.late === worst.late && entry.name < worst.name)) worst = entry;
  }
  return worst;
}

export type PoNextStep =
  | { kind: "open"; label: string }
  | { kind: "supplier"; label: string; supplierId: string }
  /** Review a delivery waiting for approval: opens the order on that delivery. */
  | { kind: "delivery"; label: string; heldDeliveryId: string | null }
  /** Nothing to do on the web: the counter books it in, or someone else approves first. */
  | { kind: "note"; label: string };

/** "Delivered, not booked in" when goods are at the branch, otherwise the stage's own label. */
export function rowStageLabel(row: Pick<PurchaseOrderListItem, "status" | "waitingDelivery">): string {
  if (row.waitingDelivery) return "Delivered, not booked in";
  return stageLabel(poStage(row.status));
}

/**
 * One next step per order: issue a draft, approve what waits on the viewer, review a delivery
 * waiting for approval, say "At the counter" for one ready to post there, chase a supplier who is
 * late, otherwise view the order. Receiving is counter work, so the web offers no "receive" step.
 */
export function poNextStep(
  row: PurchaseOrderListItem,
  opts: { canWrite: boolean; canApprove: boolean },
  today: Date = new Date(),
): PoNextStep {
  const stage = poStage(row.status);
  if (stage === "draft" && opts.canWrite) return { kind: "open", label: "Issue" };
  if (stage === "awaiting_approval" && opts.canApprove) return { kind: "open", label: "Approve" };
  const delivery = row.waitingDelivery;
  if (delivery) {
    if (delivery.state === "at_counter") return { kind: "note", label: "At the counter" };
    if (opts.canApprove) {
      return {
        kind: "delivery",
        label: "Review delivery",
        heldDeliveryId: delivery.source === "held_delivery" ? delivery.id : null,
      };
    }
    return { kind: "note", label: "Delivery awaiting approval" };
  }
  if (daysLate(row, today) > 0) return { kind: "supplier", label: "Chase supplier", supplierId: row.supplier.id };
  return { kind: "open", label: "View order" };
}

/**
 * Whether an order belongs in the list for a stage filter. Finished stages (received, closed)
 * only show orders from the chosen period; open stages always show, because a late order from
 * last quarter still needs chasing. "overdue" and "receivable" are kept for old links.
 */
export function matchesStageFilter(
  row: PurchaseOrderListItem,
  filter: PoStatusFilter,
  inPeriod: (row: PurchaseOrderListItem) => boolean,
  today: Date = new Date(),
): boolean {
  const stage = poStage(row.status);
  const finished = stage === "received" || stage === "closed";
  if (filter === "all") return finished ? inPeriod(row) : true;
  if (filter === "overdue") return daysLate(row, today) > 0;
  if (filter === "receivable") return stage === "with_supplier" || stage === "partly_received";
  const wanted = stageForFilter(filter);
  if (wanted) return stage === wanted && (finished ? inPeriod(row) : true);
  return row.status === filter;
}

/** Ordered, received and still-on-order money for orders raised in the period. */
export function periodTotals(
  rows: ReadonlyArray<PurchaseOrderListItem>,
  inPeriod: (row: PurchaseOrderListItem) => boolean,
): { ordered: number; received: number; onOrder: number; count: number } {
  let ordered = 0;
  let received = 0;
  let onOrder = 0;
  let count = 0;
  for (const row of rows) {
    if (!inPeriod(row)) continue;
    count += 1;
    const stage = poStage(row.status);
    // Only orders the supplier has: drafts and orders awaiting approval commit no money yet.
    if (stage === "closed" || stage === "draft" || stage === "awaiting_approval") continue;
    const value = poEstimatedValue(row.items, row.shippingCharges);
    const share = receivedPercent(row) / 100;
    ordered += value;
    received += value * share;
    if (stage !== "received") onOrder += value * (1 - share);
  }
  return { ordered, received, onOrder, count };
}

/** "Issued 6 Nov" under the order number once it went to the supplier, "Created 6 Nov" before. */
export function madeLine(row: Pick<PurchaseOrderListItem, "createdAt" | "issuedAt">): string {
  const fmt = (iso: string) =>
    new Date(iso).toLocaleDateString(DISPLAY_LOCALE, { day: "numeric", month: "short" });
  return row.issuedAt ? `Issued ${fmt(row.issuedAt)}` : `Created ${fmt(row.createdAt)}`;
}
