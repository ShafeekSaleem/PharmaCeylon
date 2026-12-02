import type { Prisma } from "@prisma/client";

/**
 * Offline sales still pending posting (W5 #67; P5 #51, approved D1).
 *
 * A sale rung up at an offline counter that could not post its stock when it synced opens an
 * offline stock case. Those units have left the shelf but central stock has not posted them:
 * they are not in `batch_stock` and not in the ledger. Inventory shows them **apart** from
 * posted stock — never subtracted from on hand or available, never as a reservation. A case
 * settles whole, so every line of an open case is pending.
 */
type Db = Pick<Prisma.TransactionClient, "offlineStockDiscrepancyLine" | "offlineStockDiscrepancy">;

const openLines = (tenantId: string, branchId: string) => ({
  tenantId,
  branchId,
  case: { tenantId, branchId, status: "open" as const },
});

/** Units pending posting per batch or per product; only keys with pending units appear. */
export async function pendingOfflineUnits(
  db: Db,
  tenantId: string,
  branchId: string,
  by: "batchId" | "productId",
  ids?: readonly string[],
): Promise<Map<string, number>> {
  if (ids && ids.length === 0) return new Map();
  const rows = await db.offlineStockDiscrepancyLine.groupBy({
    by: [by],
    where: { ...openLines(tenantId, branchId), ...(ids ? { [by]: { in: [...new Set(ids)] } } : {}) },
    _sum: { soldQuantity: true },
  });
  const result = new Map<string, number>();
  for (const row of rows) {
    const units = row._sum.soldQuantity ?? 0;
    if (units > 0) result.set((row as Record<string, unknown>)[by] as string, units);
  }
  return result;
}

/** The branch's totals: units and the offline sales (open cases) holding them. */
export async function pendingOfflineTotals(db: Db, tenantId: string, branchId: string) {
  const [units, sales] = await Promise.all([
    db.offlineStockDiscrepancyLine.aggregate({ where: openLines(tenantId, branchId), _sum: { soldQuantity: true } }),
    db.offlineStockDiscrepancy.count({ where: { tenantId, branchId, status: "open" } }),
  ]);
  return { units: units._sum.soldQuantity ?? 0, sales };
}
