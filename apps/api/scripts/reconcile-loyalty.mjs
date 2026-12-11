import "dotenv/config";
import pg from "pg";

/**
 * C1 #397: read-only check that every loyalty member's cached balance still equals their ledger.
 *
 *   node scripts/reconcile-loyalty.mjs            # every tenant
 *   node scripts/reconcile-loyalty.mjs <tenantId> # one tenant
 *
 * Three things must hold for each member:
 *   - points_balance = the sum of their ledger rows;
 *   - it also = what is left in their lots minus points taken back but not yet paid off;
 *   - no lot has given out more than it held (its allocations + what is left = its points).
 * Exits 1 and lists the members when anything disagrees.
 */

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required");
const tenantId = process.argv[2] ?? null;

const pool = new pg.Pool({ connectionString: databaseUrl, max: 1 });
try {
  const { rows } = await pool.query(
    `WITH ledger AS (
       SELECT member_id, SUM(points)::int AS total,
              SUM(CASE WHEN points > 0 THEN remaining_points ELSE 0 END)::int AS open_lots
         FROM loyalty_ledger_entry
        WHERE ($1::uuid IS NULL OR tenant_id = $1::uuid)
        GROUP BY member_id
     ), debt AS (
       SELECT e.member_id, SUM(-e.points - COALESCE(a.allocated, 0))::int AS owed
         FROM loyalty_ledger_entry e
         LEFT JOIN (
           SELECT debit_entry_id, SUM(points) AS allocated
             FROM loyalty_point_allocation GROUP BY debit_entry_id
         ) a ON a.debit_entry_id = e.id
        WHERE e.points < 0 AND ($1::uuid IS NULL OR e.tenant_id = $1::uuid)
        GROUP BY e.member_id
     )
     SELECT m.tenant_id, m.id AS member_id, m.customer_id, m.points_balance,
            COALESCE(l.total, 0) AS ledger_total,
            COALESCE(l.open_lots, 0) - COALESCE(d.owed, 0) AS lots_less_debt
       FROM customer_loyalty m
       LEFT JOIN ledger l ON l.member_id = m.id
       LEFT JOIN debt d ON d.member_id = m.id
      WHERE ($1::uuid IS NULL OR m.tenant_id = $1::uuid)
        AND (m.points_balance <> COALESCE(l.total, 0)
          OR m.points_balance <> COALESCE(l.open_lots, 0) - COALESCE(d.owed, 0))
      ORDER BY m.tenant_id, m.id`,
    [tenantId],
  );

  const lots = await pool.query(
    `SELECT e.id, e.points, e.remaining_points, COALESCE(SUM(a.points), 0)::int AS given
       FROM loyalty_ledger_entry e
       LEFT JOIN loyalty_point_allocation a ON a.lot_entry_id = e.id
      WHERE e.points > 0 AND ($1::uuid IS NULL OR e.tenant_id = $1::uuid)
      GROUP BY e.id, e.points, e.remaining_points
     HAVING e.remaining_points + COALESCE(SUM(a.points), 0) <> e.points`,
    [tenantId],
  );

  if (rows.length > 0 || lots.rows.length > 0) {
    console.error(
      `Loyalty reconciliation failed: ${rows.length} member balance(s) and ${lots.rows.length} lot(s) disagree.`,
    );
    for (const row of rows.slice(0, 50)) {
      console.error(
        `  member ${row.member_id}: balance ${row.points_balance}, ledger ${row.ledger_total}, lots less debt ${row.lots_less_debt}`,
      );
    }
    for (const lot of lots.rows.slice(0, 50)) {
      console.error(`  lot ${lot.id}: ${lot.points} points, ${lot.remaining_points} left, ${lot.given} given out`);
    }
    process.exit(1);
  }
  console.log("Loyalty reconciliation passed: every balance matches its ledger and lots.");
} finally {
  await pool.end();
}
