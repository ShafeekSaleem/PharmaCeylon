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

/** Assignees may not set or reset priority on their own task (including owners and managers). */
export function assertAssigneeMaySetOwnPriority(
  user: RequestUser,
  assigneeUserId: string | null | undefined,
): void {
  if (!assigneeUserId || assigneeUserId !== user.userId) return;
  throw new ForbiddenException({ code: "assignee_cannot_set_own_priority" });
}