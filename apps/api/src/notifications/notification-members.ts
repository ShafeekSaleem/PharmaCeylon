import type { Prisma, PrismaClient } from "@prisma/client";

type Db = Pick<PrismaClient, "tenantMembership"> | Pick<Prisma.TransactionClient, "tenantMembership">;

/**
 * The people among `userIds` who may still hear from this pharmacy: an active account with an
 * active membership of an active pharmacy. Users › Deactivate switches off the membership and
 * keeps the branch roles, so a branch role alone never makes someone a recipient.
 */
export async function activeMemberIds(
  db: Db,
  tenantId: string,
  userIds: readonly string[],
): Promise<Set<string>> {
  if (!userIds.length) return new Set();
  const rows = await (db as Pick<PrismaClient, "tenantMembership">).tenantMembership.findMany({
    where: {
      tenantId,
      userId: { in: [...new Set(userIds)] },
      isActive: true,
      user: { isActive: true },
      tenant: { isActive: true },
    },
    select: { userId: true },
  });
  return new Set(rows.map((row) => row.userId));
}

/** Prisma filter: a person's membership of this pharmacy is active (for relation filters). */
export function activeMembershipWhere(tenantId: string): Prisma.AppUserWhereInput {
  return {
    isActive: true,
    tenantMemberships: { some: { tenantId, isActive: true, tenant: { isActive: true } } },
  };
}
