import { NotFoundException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { POS_ROLLOUT_SELECT, resolvePosRollout } from "../tenant/pos-rollout";
import { denied } from "../terminals/terminal-wire";

/**
 * P6 #52 / P1 #47: physical stock work is counter work at a branch live on PharmaCeylon POS.
 *
 * The browser routes that post stock (transfer ship and receive, supplier-return completion,
 * receiving, held deliveries, held write-offs, opening-stock posting and undo) still exist for
 * branches that sell from the web. At a live branch they refuse with `TERMINAL_REQUIRED`: the
 * counter sends the same operation as a signed command, which calls the `*InTransaction` core
 * directly and never passes through this check. Before go-live, and during an owner's fallback
 * (the web is the branch's system again), the browser may still post.
 *
 * Call it as the first statement inside the browser route's transaction, so the rollout is read
 * where the stock moves, not before it.
 */
export async function assertBrowserMayPostPhysical(
  db: Pick<Prisma.TransactionClient, "branch">,
  tenantId: string,
  branchId: string,
): Promise<void> {
  const branch = await db.branch.findFirst({
    where: { id: branchId, tenantId },
    select: POS_ROLLOUT_SELECT,
  });
  if (!branch) throw new NotFoundException("Branch not found");
  if (resolvePosRollout(branch).state === "live") denied("TERMINAL_REQUIRED");
}
