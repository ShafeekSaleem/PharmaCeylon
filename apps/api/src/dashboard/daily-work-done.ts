/**
 * Phone Work list (17 Dec 2026): "Done today" reads finished steps from the audit trail rather
 * than storing task state, so it can't drift from the documents. Each event names the title the
 * phone shows and the permission a viewer needs to see it, the same view permission that lists
 * the open task.
 */
export const DAILY_WORK_DONE_EVENTS: Readonly<
  Record<string, { title: string; permission: string }>
> = {
  "purchase_order.approved": {
    title: "Approved purchase order",
    permission: "purchasing.view",
  },
  "purchase_order.rejected": {
    title: "Rejected purchase order",
    permission: "purchasing.view",
  },
  // Phone Phase 2: back to whoever raised it with a question; the approval task is done.
  "purchase_order.sent_back": {
    title: "Sent back purchase order",
    permission: "purchasing.view",
  },
  "goods_receipt.posted": {
    title: "Received delivery",
    permission: "purchasing.view",
  },
  "purchase_order.held_delivery_approved": {
    title: "Approved held delivery",
    permission: "purchasing.view",
  },
  "purchase_order.held_delivery_rejected": {
    title: "Rejected held delivery",
    permission: "purchasing.view",
  },
  "purchase_order.held_delivery_posted": {
    title: "Posted held delivery",
    permission: "purchasing.view",
  },
  "purchase_order.prepared_receipt_approved": {
    title: "Approved prepared receipt",
    permission: "purchasing.view",
  },
  "purchase_order.prepared_receipt_posted": {
    title: "Posted prepared receipt",
    permission: "purchasing.view",
  },
  "inventory.write_off_approved": {
    title: "Approved stock write-off",
    permission: "inventory.view",
  },
  "inventory.write_off_rejected": {
    title: "Rejected stock write-off",
    permission: "inventory.view",
  },
  "inventory.write_off_posted": {
    title: "Posted stock write-off",
    permission: "inventory.view",
  },
  "transfer.approved": {
    title: "Approved transfer",
    permission: "transfers.view",
  },
  "transfer.rejected": {
    title: "Rejected transfer",
    permission: "transfers.view",
  },
  "transfer.shipped": { title: "Sent transfer", permission: "transfers.view" },
  "transfer.received": {
    title: "Received transfer",
    permission: "transfers.view",
  },
  "transfer.closed_short": {
    title: "Closed transfer short",
    permission: "transfers.view",
  },
  "stock_request.declined": {
    title: "Declined stock request",
    permission: "transfers.view",
  },
  "return.approved": {
    title: "Approved supplier return",
    permission: "returns.view",
  },
  "return.rejected": {
    title: "Rejected supplier return",
    permission: "returns.view",
  },
  "return.completed": {
    title: "Completed supplier return",
    permission: "returns.view",
  },
  "stocktake.approved": {
    title: "Approved stocktake",
    permission: "stocktakes.use",
  },
  "stocktake.posted": {
    title: "Posted stocktake",
    permission: "stocktakes.use",
  },
  "stocktake.completed": {
    title: "Completed stocktake",
    permission: "stocktakes.use",
  },
  "sale.refund_approved": {
    title: "Approved refund",
    permission: "returns.approve",
  },
  "sale_refund.executed": { title: "Paid refund", permission: "sales.refund" },
  "supplier_cash_payout.approved": {
    title: "Approved supplier payout",
    permission: "purchasing.approve",
  },
  "supplier_cash_payout.executed": {
    title: "Paid supplier",
    permission: "suppliers.pay",
  },
  "batch.quarantined": {
    title: "Quarantined expired batch",
    permission: "inventory.view",
  },
  "batch.expiry_confirmed": {
    title: "Checked expiring batch",
    permission: "inventory.view",
  },
  "counter_work.mismatch_dismissed": {
    title: "Cleared counter mismatch",
    permission: "purchasing.approve",
  },
  "offline_stock_resolution.approved": {
    title: "Approved stock fix",
    permission: "inventory.resolve_stock_cases",
  },
  "offline_stock_case.resolved": {
    title: "Resolved stock case",
    permission: "inventory.manage",
  },
  "collected_money.resolved": {
    title: "Resolved collected money",
    permission: "tenant.management",
  },
  "import_stock.posted": {
    title: "Posted stock import",
    permission: "products.import",
  },
};

/** Event names this viewer may see, by the permissions they hold at the branch. */
export function visibleDoneEvents(has: (permission: string) => boolean): string[] {
  return Object.entries(DAILY_WORK_DONE_EVENTS)
    .filter(([, def]) => has(def.permission))
    .map(([name]) => name);
}

/** How many finished steps the phone lists; the count still covers the whole day. */
export const DAILY_WORK_DONE_LIMIT = 50;

/**
 * Phone Work phase 4: finished to-dos and routine runs. "Done today" reads them from `work_todo`
 * (a to-do can be reopened, which the audit trail can't take back), so they are not in the list
 * above; these events only close the task's alerts.
 */
export const WORK_TODO_CLOSING_EVENTS: readonly string[] = ["work_todo.done", "work_todo.cancelled"];
