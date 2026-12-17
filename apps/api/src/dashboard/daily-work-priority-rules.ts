import { Prisma } from "@prisma/client";

/**
 * Phone Work phase 2 (plan 17 Dec 2026): automatic priority, added to what the documents already
 * say. Rules are written down here so the list never hides a score:
 *
 * - Refunds, payments to recover and collected money: urgent ("Customer money waiting").
 * - A write-off of a controlled drug: urgent. Set in the write-off source, because only the
 *   source knows the product; an expired batch to quarantine is already urgent.
 * - A purchase order or transfer waiting for approval that covers a product out of stock at the
 *   branch and sold there in the last 7 days: high. Also set in those sources
 *   ({@link outOfStockSellerSql}).
 * - A batch expiring within 7 days: high; within 30 days: normal.
 * - A decision that has waited `workDecisionRaiseHours` (Settings, default 24): high. At
 *   `workDecisionAlertHours` (default 48) the owners get an alert, raised by the notification scan.
 *
 * A rule only ever raises a priority (0 urgent, 1 high, 2 normal, 3 low). A manager's priority,
 * set with a reason, still wins over all of them.
 */
export const MONEY_WAITING_KINDS = [
  "sale_refund.approve",
  "sale_refund.execute",
  "payment_recovery.review",
  "collected_money.review",
] as const;

export const DEFAULT_DECISION_RAISE_HOURS = 24;
export const DEFAULT_DECISION_ALERT_HOURS = 48;
/** How far back a sale makes an out-of-stock product a fast seller. */
export const OUT_OF_STOCK_SELLER_DAYS = 7;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export type AutoPriorityInput = {
  kind: string;
  approval: boolean;
  blocked: boolean;
  createdAt: Date;
  /** The document's own deadline (for an expiring batch, the end of its expiry day). */
  dueAt: Date | null;
  /** What the source says. */
  priorityAuto: number;
};

/** The rules above, for one row. The SQL in {@link autoPrioritySql} does the same in the list query. */
export function autoPriority(
  input: AutoPriorityInput,
  now: Date,
  raiseHours: number = DEFAULT_DECISION_RAISE_HOURS,
): { priority: number; reason: string | null } {
  const at = now.getTime();
  const raise = (level: number, reason: string) =>
    level < input.priorityAuto ? { priority: level, reason } : null;
  const rule =
    ((MONEY_WAITING_KINDS as readonly string[]).includes(input.kind)
      ? raise(0, "Customer money waiting")
      : null) ??
    (input.kind === "batch.expiry_review" && input.dueAt && input.dueAt.getTime() <= at + 7 * DAY_MS
      ? raise(1, "Expires within 7 days")
      : null) ??
    (input.kind === "batch.expiry_review" &&
    input.dueAt &&
    input.dueAt.getTime() <= at + 30 * DAY_MS
      ? raise(2, "Expires within 30 days")
      : null) ??
    (input.approval && !input.blocked && input.createdAt.getTime() <= at - raiseHours * HOUR_MS
      ? raise(1, `Waiting over ${raiseHours} h`)
      : null);
  if (rule) return rule;
  if (input.kind === "held_adjustment.approve" && input.priorityAuto === 0) {
    return { priority: 0, reason: "Controlled drug" };
  }
  return { priority: input.priorityAuto, reason: null };
}

/**
 * The same rules over the `work` rows (`w`) of the Daily work query, with `r.raise_hours` read from
 * the tenant's settings. Keep in step with {@link autoPriority}.
 */
export function autoPrioritySql(now: Date): { priority: Prisma.Sql; reason: Prisma.Sql } {
  // `= ANY(array)`, not `IN (...)`: the list query's counter routing is the one `kind IN`.
  const money = Prisma.sql`w.kind = ANY(${[...MONEY_WAITING_KINDS]}::text[])`;
  const raised = Prisma.sql`(w.approval AND NOT w.blocked AND w.created_at <= ${now}::timestamp - make_interval(hours => r.raise_hours))`;
  const expiresWithin = (days: number) =>
    Prisma.sql`(w.kind = 'batch.expiry_review' AND w.due_at <= ${now}::timestamp + make_interval(days => ${days}::int))`;
  const priority = Prisma.sql`LEAST(w.priority_auto, CASE
      WHEN ${money} THEN 0
      WHEN ${expiresWithin(7)} THEN 1
      WHEN ${expiresWithin(30)} THEN 2
      WHEN ${raised} THEN 1
      ELSE w.priority_auto END)`;
  const reason = Prisma.sql`CASE
      WHEN ${money} AND w.priority_auto > 0 THEN 'Customer money waiting'
      WHEN ${expiresWithin(7)} AND w.priority_auto > 1 THEN 'Expires within 7 days'
      WHEN ${expiresWithin(30)} AND w.priority_auto > 2 THEN 'Expires within 30 days'
      WHEN ${raised} AND w.priority_auto > 1 THEN 'Waiting over ' || r.raise_hours || ' h'
      WHEN w.kind = 'held_adjustment.approve' AND w.priority_auto = 0 THEN 'Controlled drug'
      ELSE NULL END`;
  return { priority, reason };
}

/** The tenant's raise limit, as a one-row `rules` relation for the Daily work query. */
export function priorityRulesSql(tenantId: string): Prisma.Sql {
  return Prisma.sql`SELECT COALESCE((SELECT ts.work_decision_raise_hours FROM tenant_settings ts
    WHERE ts.tenant_id = ${tenantId}::uuid), ${DEFAULT_DECISION_RAISE_HOURS})::int AS raise_hours`;
}

/**
 * True when a document's lines (`lines`, rows with `product_id`) hold a product that is out of
 * stock at `branch` and sold there in the last 7 days.
 */
export function outOfStockSellerSql(
  tenantId: string,
  now: Date,
  lines: Prisma.Sql,
  branch: Prisma.Sql,
): Prisma.Sql {
  return Prisma.sql`EXISTS (
    SELECT 1 FROM ${lines}
    WHERE NOT EXISTS (
        SELECT 1 FROM batch_stock bs
        WHERE bs.tenant_id = ${tenantId}::uuid AND bs.branch_id = ${branch} AND bs.product_id = li.product_id
          AND bs.on_hand_qty > bs.quarantined_qty)
      AND EXISTS (
        SELECT 1 FROM sale_item si JOIN sale sa ON sa.id = si.sale_id AND sa.tenant_id = si.tenant_id
        WHERE si.tenant_id = ${tenantId}::uuid AND sa.branch_id = ${branch} AND si.product_id = li.product_id
          AND sa.status <> 'voided'
          AND sa.sold_at >= ${now}::timestamp - make_interval(days => ${OUT_OF_STOCK_SELLER_DAYS}::int)))`;
}
