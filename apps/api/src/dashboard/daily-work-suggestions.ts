import { Prisma } from "@prisma/client";
import { WEB_CURRENCY } from "@pharmaceylon/shared";

/**
 * Phone Work phase 3b (Daily work plan, 17 Dec 2026): the rows Daily work suggests, and a branch's
 * stock request waiting on the branch asked. Like every other source they are read from the
 * documents each time; nothing here is stored. Each source returns the sixteen `work` columns.
 */

/** Orders that still bring stock in: a product on one of them is not suggested again. */
const OPEN_PO_STATUSES = Prisma.sql`('draft', 'pending_approval', 'issued', 'partially_received')`;

/** How far ahead the expiry plan looks, and the window it leaves to the 30-day expiry review. */
export const EXPIRY_PLAN_DAYS = 90;
export const EXPIRY_REVIEW_DAYS = 30;

/** Sellable units of a product at a branch, the same sum the stock screens use. */
function availableSql(tenant: string, branch: Prisma.Sql, product: Prisma.Sql, today: Date) {
  return Prisma.sql`(SELECT COALESCE(SUM(CASE WHEN b.expiry_date >= ${today}::date AND NOT b.needs_expiry_review
      THEN GREATEST(bs.on_hand_qty - bs.quarantined_qty - bs.reserved_qty, 0) ELSE 0 END), 0)::int
    FROM batch_stock bs JOIN batch b ON b.id = bs.batch_id
    WHERE bs.tenant_id = ${tenant}::uuid AND bs.branch_id = ${branch} AND bs.product_id = ${product})`;
}

/**
 * `reorder.suggest`: ranged products at or below their reorder level with nothing on an open
 * order here, one row per usual supplier (the cheapest active one that lists the product, as the
 * reorder list picks it). Row: "Reorder from Hemas · 9 items low, 3 out · Losartan 50, Metformin
 * 500 and 7 more". The id is the supplier's, so "Not now" sticks to the supplier.
 */
export function reorderSuggestionSource(
  tenant: string,
  branchId: string,
  today: Date,
  now: Date,
): Prisma.Sql {
  return Prisma.sql`
      SELECT 'reorder:' || u.supplier_id, 'reorder.suggest', 'purchasing', 'Reorder from ' || u.supplier_name,
        concat(count(*), CASE WHEN count(*) = 1 THEN ' item low' ELSE ' items low' END,
          CASE WHEN count(*) FILTER (WHERE u.available = 0) > 0
            THEN concat(', ', count(*) FILTER (WHERE u.available = 0), ' out') ELSE '' END,
          ' · ', (array_agg(u.name ORDER BY u.available, u.name))[1],
          CASE WHEN count(*) = 2 THEN concat(' and ', (array_agg(u.name ORDER BY u.available, u.name))[2])
            WHEN count(*) > 2 THEN concat(', ', (array_agg(u.name ORDER BY u.available, u.name))[2],
              ' and ', count(*) - 2, ' more')
            ELSE '' END),
        NULL::text, 'suggested', '/purchasing?action=create-po&supplierId=' || u.supplier_id, 'Create order',
        ${now}::timestamp, NULL::timestamp, 'Branch managers', false, false, false,
        CASE WHEN count(*) FILTER (WHERE u.available = 0) > 0 THEN 2 ELSE 3 END
      FROM (
        SELECT DISTINCT ON (l.product_id) l.product_id, l.name, l.available,
          s.id AS supplier_id, s.name AS supplier_name
        FROM (
          SELECT p.id AS product_id, p.name, COALESCE(st.available, 0)::int AS available, p.reorder_level
          FROM product p
          -- One pass over the branch's stock, not one look-up per product.
          LEFT JOIN (
            SELECT bs.product_id, SUM(CASE WHEN b.expiry_date >= ${today}::date AND NOT b.needs_expiry_review
                THEN GREATEST(bs.on_hand_qty - bs.quarantined_qty - bs.reserved_qty, 0) ELSE 0 END) AS available
            FROM batch_stock bs JOIN batch b ON b.id = bs.batch_id
            WHERE bs.tenant_id = ${tenant}::uuid AND bs.branch_id = ${branchId}::uuid
            GROUP BY bs.product_id
          ) st ON st.product_id = p.id
          WHERE p.tenant_id = ${tenant}::uuid AND p.is_active AND p.range_status = 'RANGED' AND p.reorder_level > 0
            AND NOT EXISTS (
              SELECT 1 FROM purchase_order_item i
              JOIN purchase_order po ON po.id = i.purchase_order_id AND po.tenant_id = i.tenant_id
              WHERE i.tenant_id = ${tenant}::uuid AND i.product_id = p.id AND po.branch_id = ${branchId}::uuid
                AND po.status IN ${OPEN_PO_STATUSES} AND i.ordered_qty > i.received_qty)
        ) l
        JOIN supplier_product_price sp ON sp.tenant_id = ${tenant}::uuid AND sp.product_id = l.product_id
        JOIN supplier s ON s.id = sp.supplier_id AND s.tenant_id = sp.tenant_id AND s.status = 'active'
        WHERE l.available <= l.reorder_level
        ORDER BY l.product_id, sp.unit_cost, s.name
      ) u
      GROUP BY u.supplier_id, u.supplier_name`;
}

/**
 * `stock_request.respond`: an open "Ask another branch" request, at the branch asked. Row: "Kandy
 * asks for stock · Augmentin 625 · 20 units · Kandy has 0, you have 140". Due on the day they need
 * it, and high when they have none.
 */
export function stockRequestSource(
  tenant: string,
  branchId: string,
  today: Date,
  deadline: (date: Prisma.Sql) => Prisma.Sql,
): Prisma.Sql {
  const there = availableSql(tenant, Prisma.sql`r.to_branch_id`, Prisma.sql`r.product_id`, today);
  const here = availableSql(tenant, Prisma.sql`r.from_branch_id`, Prisma.sql`r.product_id`, today);
  return Prisma.sql`
      SELECT 'stockrequest:' || r.id, 'stock_request.respond', 'transfers', concat(tb.name, ' asks for stock'),
        concat(p.name, ' · ', r.qty, CASE WHEN r.qty = 1 THEN ' unit' ELSE ' units' END,
          ' · ', tb.name, ' has ', ${there}, ', you have ', ${here}),
        NULL::text, 'open', '/transfers?request=' || r.id, 'Send', r.requested_at,
        ${deadline(Prisma.sql`r.needed_by`)}, 'Dispatch team', false, false, false,
        CASE WHEN ${there} = 0 THEN 1 ELSE 2 END
      FROM stock_request r
      JOIN branch tb ON tb.id = r.to_branch_id AND tb.tenant_id = r.tenant_id
      JOIN product p ON p.id = r.product_id AND p.tenant_id = r.tenant_id
      WHERE r.tenant_id = ${tenant}::uuid AND r.from_branch_id = ${branchId}::uuid AND r.status = 'open'`;
}

/**
 * The batches an expiry plan covers: sellable stock expiring after the 30-day review window and
 * within 90 days that won't sell in time at this branch's pace. Sales are the product's last 90
 * days here; batches sell earliest expiry first, so a batch's `excess` is what is left of it
 * after the expected sales until its date have used up the earlier batches.
 */
function expiryPlanBatchesSql(tenant: string, branchId: string, today: Date, now: Date) {
  return Prisma.sql`
    SELECT c.*, LEAST(c.available, c.cumulative - floor(c.sold_90 * c.days_left / ${EXPIRY_PLAN_DAYS}::numeric))::int AS excess
    FROM (
      SELECT b.id AS batch_id, b.product_id, p.name AS product_name, b.batch_no, b.expiry_date, b.cost_price,
        b.supplier_id, x.available, COALESCE(sold.qty, 0)::int AS sold_90,
        (b.expiry_date - ${today}::date) AS days_left,
        SUM(x.available) OVER (PARTITION BY b.product_id ORDER BY b.expiry_date, b.id) AS cumulative
      FROM batch b
      JOIN batch_stock bs ON bs.batch_id = b.id AND bs.tenant_id = b.tenant_id AND bs.branch_id = b.branch_id
      JOIN product p ON p.id = b.product_id AND p.tenant_id = b.tenant_id
      CROSS JOIN LATERAL (SELECT GREATEST(bs.on_hand_qty - bs.quarantined_qty - bs.reserved_qty, 0)::int AS available) x
      LEFT JOIN (
        SELECT si.product_id, SUM(si.qty) AS qty
        FROM sale_item si JOIN sale sa ON sa.id = si.sale_id AND sa.tenant_id = si.tenant_id
        WHERE si.tenant_id = ${tenant}::uuid AND sa.branch_id = ${branchId}::uuid AND sa.status <> 'voided'
          AND sa.sold_at >= ${now}::timestamp - make_interval(days => ${EXPIRY_PLAN_DAYS}::int)
        GROUP BY si.product_id
      ) sold ON sold.product_id = b.product_id
      WHERE b.tenant_id = ${tenant}::uuid AND b.branch_id = ${branchId}::uuid AND NOT b.needs_expiry_review
        AND b.expiry_date >= ${today}::date AND x.available > 0
    ) c
    WHERE c.expiry_date > ${today}::date + ${EXPIRY_REVIEW_DAYS}::int
      AND c.expiry_date <= ${today}::date + ${EXPIRY_PLAN_DAYS}::int
      AND c.cumulative - floor(c.sold_90 * c.days_left / ${EXPIRY_PLAN_DAYS}::numeric) > 0`;
}

/**
 * `batch.expiry_plan`: one row for the branch, while any batch needs a plan. Row: "Plan 3 batches
 * expiring by March · 120 units may not sell in time · LKR 41,200.00" (the value only with
 * `costs.view`). Batches within 30 days have their own expiry review rows instead.
 */
export function expiryPlanSource(
  tenant: string,
  branchId: string,
  today: Date,
  now: Date,
  canSeeCosts: boolean,
): Prisma.Sql {
  return Prisma.sql`
      SELECT 'expiryplan:' || ${branchId}::text, 'batch.expiry_plan', 'inventory',
        concat('Plan ', count(*), CASE WHEN count(*) = 1 THEN ' batch' ELSE ' batches' END,
          ' expiring by ', to_char(max(e.expiry_date), 'FMDD FMMonth')),
        concat_ws(' · ', concat(sum(e.excess), CASE WHEN sum(e.excess) = 1 THEN ' unit' ELSE ' units' END,
            ' may not sell in time'),
          CASE WHEN ${canSeeCosts} THEN concat(${WEB_CURRENCY}::text, ' ',
            to_char(sum(e.excess * e.cost_price), 'FM999,999,999,990.00')) END),
        NULL::text, 'suggested', '/inventory/batches?nearExpiryDays=' || ${EXPIRY_PLAN_DAYS}::text, 'Review',
        ${now}::timestamp, NULL::timestamp, 'Stock team', false, false, false, 3
      FROM (${expiryPlanBatchesSql(tenant, branchId, today, now)}) e
      HAVING count(*) > 0`;
}

export type ExpiryPlanRow = {
  batch_id: string;
  product_id: string;
  product_name: string;
  batch_no: string;
  expiry_date: Date;
  cost_price: Prisma.Decimal;
  supplier_id: string | null;
  supplier_name: string | null;
  available: number;
  excess: number;
  sold_90: number;
  busier_id: string | null;
  busier_name: string | null;
  busier_sold: number | null;
};

/**
 * The batches behind the expiry plan row, with who supplied each and the busiest other branch
 * that sold more of the product than this one in the last 90 days ("transfer to a busier branch").
 */
export function expiryPlanListSql(tenant: string, branchId: string, today: Date, now: Date) {
  return Prisma.sql`
    SELECT e.batch_id, e.product_id, e.product_name, e.batch_no, e.expiry_date, e.cost_price, e.supplier_id,
      s.name AS supplier_name, e.available, e.excess, e.sold_90,
      bb.id AS busier_id, bb.name AS busier_name, bb.sold AS busier_sold
    FROM (${expiryPlanBatchesSql(tenant, branchId, today, now)}) e
    LEFT JOIN supplier s ON s.id = e.supplier_id AND s.tenant_id = ${tenant}::uuid
    LEFT JOIN LATERAL (
      SELECT br.id, br.name, SUM(si.qty)::int AS sold
      FROM sale_item si
      JOIN sale sa ON sa.id = si.sale_id AND sa.tenant_id = si.tenant_id
      JOIN branch br ON br.id = sa.branch_id AND br.tenant_id = sa.tenant_id
      WHERE si.tenant_id = ${tenant}::uuid AND si.product_id = e.product_id AND sa.branch_id <> ${branchId}::uuid
        AND sa.status <> 'voided' AND sa.sold_at >= ${now}::timestamp - make_interval(days => ${EXPIRY_PLAN_DAYS}::int)
      GROUP BY br.id, br.name
      HAVING SUM(si.qty) > e.sold_90
      ORDER BY sold DESC, br.name
      LIMIT 1
    ) bb ON true
    ORDER BY e.expiry_date, e.product_name, e.batch_no`;
}
