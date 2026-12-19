import type { DailyWorkAssigneeCandidate, DailyWorkKind } from "@pharmaceylon/shared";

/**
 * Phone Work phase 2 (plan 17 Dec 2026): what the people picker knows about each person, and the
 * order it shows them in. The server still decides who may take a task; this only puts the likely
 * person first.
 */

/** The audit events that finish each kind of task, for "did this kind of task last". */
export const DAILY_WORK_FINISH_EVENTS: Partial<Record<DailyWorkKind, readonly string[]>> = {
  "purchase_order.approve": [
    "purchase_order.approved",
    "purchase_order.rejected",
    "purchase_order.sent_back",
  ],
  "purchase_order.receive": ["goods_receipt.posted"],
  "held_delivery.approve": [
    "purchase_order.held_delivery_approved",
    "purchase_order.held_delivery_rejected",
  ],
  "held_delivery.post": ["purchase_order.held_delivery_posted"],
  "prepared_receipt.approve": ["purchase_order.prepared_receipt_approved"],
  "prepared_receipt.post": ["purchase_order.prepared_receipt_posted"],
  "held_adjustment.approve": ["inventory.write_off_approved", "inventory.write_off_rejected"],
  "held_adjustment.post": ["inventory.write_off_posted"],
  "transfer.approve": ["transfer.approved", "transfer.rejected"],
  "transfer.ship": ["transfer.shipped"],
  "transfer.receive": ["transfer.received", "transfer.closed_short"],
  "goods_return.approve": ["return.approved", "return.rejected"],
  "goods_return.complete": ["return.completed"],
  "stocktake.approve": ["stocktake.approved"],
  "stocktake.post": ["stocktake.posted"],
  "sale_refund.approve": ["sale.refund_approved"],
  "sale_refund.execute": ["sale_refund.executed"],
  "supplier_cash_payout.approve": ["supplier_cash_payout.approved"],
  "supplier_cash_payout.execute": ["supplier_cash_payout.executed"],
  "batch.expiry_review": ["batch.quarantined", "batch.expiry_confirmed"],
  "counter_mismatch.review": ["counter_work.mismatch_dismissed"],
  "offline_stock_case.resolve": ["offline_stock_case.resolved"],
  "import_stock.post": ["import_stock.posted"],
  "stock_request.respond": [
    "transfer.created",
    "transfer.created_and_approved",
    "stock_request.declined",
  ],
};

/** How far back "did this kind of task last" looks. */
export const LAST_DID_WINDOW_MS = 90 * 24 * 60 * 60 * 1000;

export type AssigneeFacts = {
  onShift: ReadonlySet<string>;
  inToday: ReadonlySet<string>;
  openTasks: ReadonlyMap<string, number>;
  lastDidAt: ReadonlyMap<string, Date>;
};

export function withAssigneeFacts(
  rows: readonly DailyWorkAssigneeCandidate[],
  facts: AssigneeFacts,
  selfId: string,
): DailyWorkAssigneeCandidate[] {
  return rows.map((row) => ({
    ...row,
    self: row.id === selfId,
    onShift: facts.onShift.has(row.id),
    inToday: !facts.onShift.has(row.id) && facts.inToday.has(row.id),
    openTasks: facts.openTasks.get(row.id) ?? 0,
    lastDidAt: facts.lastDidAt.get(row.id)?.toISOString() ?? null,
  }));
}

/**
 * Best first: the caller when they may do it ("Assign to me"), then everyone who may, on shift
 * first, then in today, then fewer open tasks, then who did this kind of task most recently, then
 * by name. People who can't take it come last, by name.
 */
export function comparePickerCandidates(
  a: DailyWorkAssigneeCandidate,
  b: DailyWorkAssigneeCandidate,
): number {
  const rank = (row: DailyWorkAssigneeCandidate) => (row.eligible ? (row.self ? 0 : 1) : 2);
  const byRank = rank(a) - rank(b);
  if (byRank !== 0) return byRank;
  if (a.eligible) {
    const presence = (row: DailyWorkAssigneeCandidate) => (row.onShift ? 0 : row.inToday ? 1 : 2);
    const byPresence = presence(a) - presence(b);
    if (byPresence !== 0) return byPresence;
    const byLoad = (a.openTasks ?? 0) - (b.openTasks ?? 0);
    if (byLoad !== 0) return byLoad;
    const last = (row: DailyWorkAssigneeCandidate) =>
      row.lastDidAt ? Date.parse(row.lastDidAt) : Number.NEGATIVE_INFINITY;
    const byLast = last(b) - last(a);
    if (byLast !== 0 && !Number.isNaN(byLast)) return byLast;
  }
  return a.name.localeCompare(b.name);
}
