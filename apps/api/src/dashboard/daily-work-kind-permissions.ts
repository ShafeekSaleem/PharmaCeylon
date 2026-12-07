import type { DailyWorkKind } from "@pharmaceylon/shared";
import { DAILY_WORK_KIND_DEFS } from "./daily-work-kinds";
import { APPROVAL_ACTIONS } from "../security/approval-documents";

/** Permission required to complete the item's current step (assignee eligibility). */
const STEP_PERMISSION_BY_KIND: Partial<Record<DailyWorkKind, string>> = {
  "purchase_order.approve": "purchasing.approve",
  "purchase_order.draft": "purchasing.manage",
  "purchase_order.receive": "purchasing.receive",
  "held_delivery.approve": "purchasing.approve",
  "held_delivery.post": "purchasing.receive",
  "prepared_receipt.approve": "purchasing.approve",
  "prepared_receipt.post": "purchasing.receive",
  "held_adjustment.approve": "inventory.write_off",
  "held_adjustment.post": "inventory.write_off",
  "transfer.approve": "transfers.approve",
  "transfer.ship": "transfers.manage",
  "transfer.receive": "transfers.manage",
  "goods_return.approve": "returns.approve",
  "goods_return.draft": "returns.process",
  "goods_return.complete": "returns.process",
  "stocktake.approve": "stocktakes.review",
  "stocktake.post": "stocktakes.review",
  "stocktake.complete": "stocktakes.review",
  "stocktake.prepare": "stocktakes.review",
  "stocktake.count": "stocktakes.use",
  "import_stock.post": "products.import",
  "held_sale.resume": "sales.pos_use",
  "held_sale.pharmacist_review": "sales.approve_controlled",
  "batch.expiry_review": "inventory.quarantine",
  "sale_refund.approve": "returns.approve",
  "sale_refund.execute": "sales.refund",
  "offline_stock_case.review": "inventory.resolve_stock_cases",
  "offline_stock_case.resolve": "inventory.manage",
  "offline_journal.review": "sales.review_offline_entries",
  "offline_permission.renew": "tenant.management",
  "supplier_cash_payout.approve": "purchasing.approve",
  "supplier_cash_payout.execute": "suppliers.pay",
  "counter_mismatch.review": "purchasing.approve",
  "sale_incident.review": "tenant.management",
  "payment_recovery.review": "tenant.management",
  "collected_money.review": "tenant.management",
  "setup.business_branch": "tenant.management",
  "setup.products": "tenant.management",
  "setup.opening_inventory": "tenant.management",
  "setup.sales_settings": "tenant.management",
  "setup.enroll_counter": "tenant.management",
  "setup.checkout": "tenant.management",
};

export function dailyWorkStepPermission(kind: DailyWorkKind): string {
  const direct = STEP_PERMISSION_BY_KIND[kind];
  if (direct) return direct;
  const def = DAILY_WORK_KIND_DEFS[kind];
  if (def && "approvalAction" in def) {
    return APPROVAL_ACTIONS[def.approvalAction].approvalPermission;
  }
  return "tenant.management";
}