import type { Prisma } from "@prisma/client";

/**
 * The lock one owner's approval covers serialize on while a new cover is checked for overlap
 * and written. Transaction-scoped, so it ends with the transaction. Hash collisions only
 * over-serialize.
 */
export function lockGrantorCovers(tx: Prisma.TransactionClient, tenantId: string, grantorUserId: string) {
  const lockKey = `approval-cover:${tenantId}:${grantorUserId}`;
  return tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;
}
