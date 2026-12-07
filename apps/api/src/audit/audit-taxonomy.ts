/**
 * Shared classification for AuditEvent rows, used by both the events list (module/severity
 * filters) and the summary endpoint (KPI counts) so the two stay in lockstep.
 */

export type AuditModuleKey =
  | "sales"
  | "purchasing"
  | "returns"
  | "inventory"
  | "products"
  | "suppliers"
  | "transfers"
  | "stocktakes"
  | "users"
  | "security"
  | "counters"
  | "daily_work"
  | "settings";

export const AUDIT_MODULE_EVENT_PREFIXES: Record<AuditModuleKey, string[]> = {
  sales: ["sale"],
  purchasing: ["purchase_order", "goods_receipt"],
  returns: ["return"],
  inventory: ["inventory", "batch", "stock_adjustment"],
  products: ["product", "products"],
  suppliers: ["supplier", "supplier_invoice"],
  transfers: ["transfer"],
  stocktakes: ["stocktake"],
  users: ["user", "role"],
  security: ["auth"],
  // W10 #72: counters, their keys, shifts, offline journals and what was settled from them.
  counters: [
    "terminal",
    "till_shift",
    "offline_journal_settlement",
    "offline_stock_discrepancy",
    "offline_stock_resolution",
    "collected_money",
    "sale_incident",
    "counter_work",
    "management_approval",
  ],
  // W10 #72 / W11 #145: who assigned a task to whom and who changed its priority. The task's
  // own outcome (approved, posted, executed) stays on its document's events above.
  daily_work: ["daily_work"],
  settings: ["tenant", "branch", "tenant_settings"],
};

export function eventNamePrefixesForModule(moduleKey: string): string[] | null {
  return AUDIT_MODULE_EVENT_PREFIXES[moduleKey as AuditModuleKey] ?? null;
}

/**
 * Exact eventName values considered critical — void/refund, destructive or
 * access-affecting changes, and security-sensitive events. Kept as an explicit
 * allowlist (rather than inferred from the verb) since e.g. "updated" is routine
 * for most entities but a role permission update is not.
 */
export const CRITICAL_AUDIT_EVENT_NAMES: ReadonlySet<string> = new Set([
  "sale.voided",
  "sale.refunded",
  "user.deleted",
  "user.deactivated",
  "user.sessions.force_logout",
  "user.branch_role.removed",
  "role.deleted",
  "role.permissions_updated",
  "purchase_order.rejected",
  "purchase_order.short_closed",
  "purchase_order.cancelled",
  "transfer.rejected",
  "transfer.cancelled",
  "return.rejected",
  "return.cancelled",
  "batch.quarantined",
  "auth.login_failed",
  // Where a branch may sell from (D-W1): each moves checkout between the web and the counter.
  "branch.pos_rollout_live",
  "branch.pos_rollout_not_live",
  "branch.pos_fallback_started",
  "branch.pos_fallback_extended",
  "branch.pos_fallback_ended",
  // W10 #72: a counter's key and offline permissions.
  "terminal.revoked",
  "terminal.retired",
  "terminal.offline_assignment_authorized",
  "terminal.offline_assignment_revoked",
  "terminal.offline_delegation_granted",
  "terminal.offline_delegation_revoked",
  "terminal.journal_recovery_approved",
  "offline_journal_settlement.settled",
]);

export function isCriticalAuditEvent(eventName: string): boolean {
  return CRITICAL_AUDIT_EVENT_NAMES.has(eventName);
}
