import type { DailyWorkKind, WorkPlace } from "@pharmaceylon/shared";
import {
  APPROVAL_ACTIONS,
  type ApprovalAction,
} from "../security/approval-documents";
import { MUTATION_ACTIONS } from "../security/mutation-actions";
import { classifyProfile } from "../security/operation-classification";

type MutationKey = keyof typeof MUTATION_ACTIONS;

/**
 * Each daily-work kind names the step that finishes it. `approvalAction`: the item is an approved
 * document waiting for that registry action, which also supplies the executing route; `executes`:
 * any other step's route. `null`: management work, always done on the web.
 */
type KindDef =
  | { approvalAction: ApprovalAction }
  | { executes: MutationKey | null };

export const DAILY_WORK_KIND_DEFS: Readonly<Record<DailyWorkKind, KindDef>> = {
  "purchase_order.approve": { executes: null },
  "purchase_order.draft": { executes: null },
  "purchase_order.receive": { approvalAction: "purchase_order.receive" },
  "held_delivery.approve": { executes: null },
  "held_delivery.post": { approvalAction: "held_delivery.post" },
  "prepared_receipt.approve": { executes: null },
  "prepared_receipt.post": { approvalAction: "prepared_receipt.post" },
  "held_adjustment.approve": { executes: null },
  "held_adjustment.post": { approvalAction: "held_adjustment.post" },
  "transfer.approve": { executes: null },
  "transfer.ship": { approvalAction: "transfer.ship" },
  "transfer.receive": { executes: "POST /api/v1/transfers/:id/receive" },
  "goods_return.approve": { executes: null },
  "goods_return.draft": { executes: null },
  "goods_return.complete": { approvalAction: "goods_return.complete" },
  "stocktake.approve": { executes: null },
  "stocktake.post": { approvalAction: "stocktake.post" },
  "stocktake.complete": { executes: "POST /api/v1/stocktakes/:id/complete" },
  "stocktake.prepare": { executes: null },
  "stocktake.count": { executes: "PATCH /api/v1/stocktakes/:id/lines" },
  // Staged opening stock (D-W2) has no approval: staging it is the management decision.
  "import_stock.post": {
    executes: "POST /api/v1/products/import/:importId/stock/post",
  },
  "held_sale.resume": { executes: "POST /api/v1/sales/checkout" },
  "held_sale.pharmacist_review": { executes: "POST /api/v1/sales/checkout" },
  "batch.expiry_review": {
    executes: "POST /api/v1/inventory/batches/:id/quarantine",
  },
  // A refund prepared remotely (P6): approval over the threshold, then the counter refunds it.
  "sale_refund.approve": { executes: null },
  "sale_refund.execute": { approvalAction: "sale_refund.execute" },
  // P5 #51: an offline sale's stock waits on a case; review and approve a plan on the web, then
  // the counter counts, corrects and posts it.
  "offline_stock_case.review": { executes: null },
  "offline_stock_case.resolve": { approvalAction: "offline_stock_resolution.execute" },
  // P5 #51: a counter's journal stopped on an entry the server rejected or that conflicts with
  // what it accepted. Nothing after it syncs until someone reviews it.
  "offline_journal.review": { executes: null },
  // W9 #71: the offline counter hasn't renewed its permission; it renews by itself once the
  // counter is online with someone signed in, so the web only points at the counter.
  "offline_permission.renew": { executes: null },
  "supplier_cash_payout.approve": { executes: null },
  "supplier_cash_payout.execute": { approvalAction: "supplier_cash_payout.execute" },
  // P6 #52 decision 1: the counter says an approved document doesn't match. Answered on the web,
  // by approving a corrected version or keeping it as approved.
  "counter_mismatch.review": { executes: null },
  // W4 sales recovery manager queues — review-only; execution stays in Sales tabs / counter.
  "sale_incident.review": { executes: null },
  "payment_recovery.review": { executes: null },
  "collected_money.review": { executes: null },
  // W8 #70: onboarding steps are management work on the web. Enrolling a counter is done on its
  // computer, but the step this row opens (Settings → Counters) is the web's.
  "setup.business_branch": { executes: null },
  "setup.products": { executes: null },
  "setup.opening_inventory": { executes: null },
  "setup.sales_settings": { executes: null },
  "setup.enroll_counter": { executes: null },
  "setup.checkout": { executes: null },
  "setup.invite_team": { executes: null },
  // Phone Work phase 3b: suggestions start a document (an order, a transfer); answering a
  // branch's stock request sends a transfer. Each is the web's or the phone's, never the counter's.
  "reorder.suggest": { executes: null },
  "batch.expiry_plan": { executes: null },
  "stock_request.respond": { executes: null },
  // Phone Work phase 4: to-dos and routine runs are marked done from Work, never at the counter.
  "todo.do": { executes: null },
  "routine.check": { executes: null },
};

export function kindOperation(kind: DailyWorkKind): MutationKey | null {
  const def = DAILY_WORK_KIND_DEFS[kind];
  return "approvalAction" in def
    ? (APPROVAL_ACTIONS[def.approvalAction].operation as MutationKey)
    : def.executes;
}

/** Whether a route's effects need an enrolled counter (D10). Checkout and refunds always move
 * stock, so a profile that needs per-request facts counts as physical. */
export function isPhysicalOperation(operation: string): boolean {
  if (!Object.hasOwn(MUTATION_ACTIONS, operation))
    throw new Error(`Unclassified daily-work operation: ${operation}`);
  try {
    return classifyProfile(MUTATION_ACTIONS[operation as MutationKey])
      .requiresLocalTerminal;
  } catch {
    return true;
  }
}

/** Kinds finished by an approved document's physical execution: "approved, waiting at the counter". */
export function approvedWaitingKinds(): DailyWorkKind[] {
  return (Object.keys(DAILY_WORK_KIND_DEFS) as DailyWorkKind[]).filter(
    (kind) => {
      const def = DAILY_WORK_KIND_DEFS[kind];
      return (
        ("approvalAction" in def || kind === "import_stock.post") &&
        isPhysicalOperation(kindOperation(kind)!)
      );
    },
  );
}

/** At a live branch (fallback included: other pages keep their counter handoffs), a step whose
 * route is physical is done at the counter. Not-live branches keep today's web behaviour. */
export function counterKinds(live: boolean): DailyWorkKind[] {
  if (!live) return [];
  return (Object.keys(DAILY_WORK_KIND_DEFS) as DailyWorkKind[]).filter(
    (kind) => {
      const operation = kindOperation(kind);
      return operation !== null && isPhysicalOperation(operation);
    },
  );
}

export function workPlace(kind: DailyWorkKind, live: boolean): WorkPlace {
  return counterKinds(live).includes(kind) ? "counter" : "web";
}

/**
 * The kinds a Daily work read can return, or null for every kind: the caller's own list
 * (`kinds`), narrowed by the page's `kind` filter, as the statement's source scope narrows them.
 */
export function wantedDailyWorkKinds(
  kinds: readonly DailyWorkKind[] | undefined,
  kind: string | undefined,
): ReadonlySet<string> | null {
  if (!kinds && !kind) return null;
  if (!kinds) return new Set([kind!]);
  return new Set(kind ? kinds.filter((wanted) => wanted === kind) : kinds);
}
