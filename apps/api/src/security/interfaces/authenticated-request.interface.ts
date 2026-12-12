import { Request } from "express";
import { RoleName } from "@prisma/client";

export type BranchRole = {
  branchId: string;
  role: RoleName;
  /** FK to the tenant's Role row driving permission resolution; see UserBranchRole.roleId. */
  roleId?: string | null;
};

export type RequestUser = {
  userId: string;
  tenantId: string;
  email: string;
  fullName: string;
  branchRoles: BranchRole[];
  /** "cookie" for browser flows, "bearer" for mobile/scripts. Used by CsrfGuard. */
  authMethod: "cookie" | "bearer";
  /** Validated access-token version; mandatory for fresh terminal authorization. */
  tokenVersion?: number;
  /**
   * D-W5: set when a PIN at an enrolled counter opened this login. It then reaches only
   * `@CounterRoute()` handlers, at this branch, while this counter staff session is open.
   */
  counter?: { workSessionId: string; branchId: string };
  /** M2 #398 Phase 3: the phone app opened this login; `@CounterWork()` routes refuse it. */
  client?: "phone";
};

/** Omit `cookies` so we can keep it optional before `cookie-parser` runs. */
export interface AuthenticatedRequest extends Omit<Request, "cookies"> {
  user?: RequestUser;
  branchId?: string;
  cookies?: Record<string, string>;
}
