import { ConflictException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";

/**
 * P5 #51, approved D1: the batches an open offline discrepancy case still holds. Central
 * checkout refuses them and offline snapshots mark them `stockReviewRequired`; every other
 * batch, including other batches of the same product, keeps selling.
 *
 * Read under the batch row locks (`StockService.lockBatches`): the sync that opens a case takes
 * the same locks before it adds the block, so a checkout either sees the block or posts first.
 */
export async function blockedBatchIds(
  tx: Prisma.TransactionClient,
  tenantId: string,
  branchId: string,
  batchIds?: readonly string[],
): Promise<Set<string>> {
  if (batchIds && batchIds.length === 0) return new Set();
  const rows = await tx.batchSaleBlock.findMany({
    where: {
      tenantId,
      branchId,
      releasedAt: null,
      ...(batchIds ? { batchId: { in: [...new Set(batchIds)] } } : {}),
    },
    select: { batchId: true },
  });
  return new Set(rows.map((row) => row.batchId));
}

/**
 * P6 #52: the block is not only for selling. A transfer or supplier return that takes units out of
 * a batch an open offline case holds would move stock the case is still working out (the count
 * that settles the case could then find the shelf empty while the units sit in transit). Refuse
 * with the same code checkout uses. Call under the batch row locks.
 */
export async function assertBatchesNotUnderReview(
  tx: Prisma.TransactionClient,
  tenantId: string,
  branchId: string,
  batchIds: readonly string[],
  action: string,
): Promise<void> {
  const blocked = await blockedBatchIds(tx, tenantId, branchId, batchIds);
  if (blocked.size === 0) return;
  const batch = await tx.batch.findFirst({
    where: { tenantId, id: { in: [...blocked] } },
    select: { batchNo: true },
  });
  throw new ConflictException({
    code: "BATCH_STOCK_REVIEW",
    message: `Batch ${batch?.batchNo ?? ""} is paused while an offline sale's stock is reviewed. ${action} once the case is resolved.`,
  });
}
