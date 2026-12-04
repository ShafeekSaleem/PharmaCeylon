import { ForbiddenException } from "@nestjs/common";
import { RoleName } from "@prisma/client";
import type { ActorAccess } from "../security/access.service";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";

/** Owners and managers at the branch with `tenant.management` may assign or set priority (W11 #145). */
export function canManageDailyWorkAssignment(
  user: RequestUser,
  branchId: string,
  actor: ActorAccess,
): boolean {
  if (!actor.has("tenant.management")) return false;
  return user.branchRoles.some(
    (entry) =>
      entry.branchId === branchId &&
      (entry.role === RoleName.owner || entry.role === RoleName.manager),
  );
}

/** Assignees may not raise or clear priority on their own task unless they are owner/manager at the branch. */
export function assertAssigneeMaySetOwnPriority(
  user: RequestUser,
  branchId: string,
  assigneeUserId: string | null | undefined,
): void {
  if (!assigneeUserId || assigneeUserId !== user.userId) return;
  const ownerOrManager = user.branchRoles.some(
    (entry) =>
      entry.branchId === branchId &&
      (entry.role === RoleName.owner || entry.role === RoleName.manager),
  );
  if (!ownerOrManager) {
    throw new ForbiddenException({ code: "assignee_cannot_set_own_priority" });
  }
}