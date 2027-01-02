import { NotFoundException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type { AccessService, ActorAccess } from "../security/access.service";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";

/**
 * One prescription the caller may act on with `permission`, at whichever branch recorded it. A
 * customer's history spans branches, so a link from it opens a prescription from any branch the
 * person holds the permission at; anywhere else it is "not found", like a sale's.
 */
export async function findAccessiblePrescription(
  db: Pick<Prisma.TransactionClient, "prescription">,
  access: Pick<AccessService, "resolve">,
  user: RequestUser,
  id: string,
  permission: string,
): Promise<{ id: string; branchId: string; rxNumber: string; actor: Pick<ActorAccess, "has"> }> {
  const rx = await db.prescription.findFirst({
    where: { id, tenantId: user.tenantId },
    select: { id: true, branchId: true, rxNumber: true },
  });
  const actor = rx ? await access.resolve(user, rx.branchId) : null;
  if (!rx || !actor?.has(permission)) throw new NotFoundException("Prescription not found at a branch you work at");
  return { ...rx, actor };
}
