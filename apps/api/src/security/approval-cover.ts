import { RoleName } from "@prisma/client";

/** What the cover check needs from Prisma or a transaction client. */
type CoverDb = {
  approvalCover?: {
    findMany(args: unknown): Promise<{ grantorUserId: string }[]>;
  };
  userBranchRole: { count(args: unknown): Promise<number> };
  tenantMembership: { count(args: unknown): Promise<number> };
};

/**
 * Phone app plan, Phase 3 item 6, approval cover: the rule beside self-approval. True when an
 * owner handed `userId` their approvals at `branchId` and the cover is running at `now`: not
 * ended, between its start and end. The owner who gave it must still be an active owner, or the
 * cover lapses. Callers ask only for a manager at the branch whose role may not approve its own
 * requests; the cover gives no other permission.
 */
export async function coverLetsSelfApprove(
  db: CoverDb,
  tenantId: string,
  userId: string,
  branchId: string,
  now: Date = new Date(),
): Promise<boolean> {
  // Unit tests reach here with partial Prisma stand-ins: no table, no cover.
  if (typeof db.approvalCover?.findMany !== "function") return false;
  const covers = await db.approvalCover.findMany({
    where: {
      tenantId,
      coverUserId: userId,
      revokedAt: null,
      startsAt: { lte: now },
      endsAt: { gt: now },
      branches: { some: { branchId } },
    },
    select: { grantorUserId: true },
    take: 5,
  });
  for (const cover of covers) {
    const [owner, member] = await Promise.all([
      db.userBranchRole.count({
        where: { tenantId, userId: cover.grantorUserId, role: RoleName.owner },
      }),
      db.tenantMembership.count({
        where: { tenantId, userId: cover.grantorUserId, isActive: true },
      }),
    ]);
    if (owner > 0 && member > 0) return true;
  }
  return false;
}
