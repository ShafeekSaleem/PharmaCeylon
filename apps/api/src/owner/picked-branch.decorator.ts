import { createParamDecorator, ExecutionContext } from "@nestjs/common";
import type { AuthenticatedRequest } from "../security/interfaces/authenticated-request.interface";

/**
 * Phone plan Phase 3: the branch picked at the top of the phone (`x-branch-id`, checked by
 * TenantBranchGuard), or null for "All branches". The owner reads then narrow to it.
 */
export const PickedBranchId = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string | null => {
    const req = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    return req.branchId ?? null;
  },
);
