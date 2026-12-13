import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { RoleName } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";

export type UserContext = {
  userId: string;
  tenantId: string;
  email: string;
  fullName: string;
  isActive: boolean;
  tokenVersion: number;
  branchRoles: Array<{
    branchId: string;
    role: RoleName;
    roleId: string | null;
  }>;
};

type CacheEntry = {
  value: UserContext;
  expiresAt: number;
};

/**
 * In-process TTL cache for per-request authorization context.
 *
 * Why not embed roles in the JWT?
 *   - Role/branch changes wouldn't take effect until token expiry.
 *
 * Why cache at all?
 *   - Every authenticated request would otherwise hit the DB twice
 *     (user + branchRoles JOIN). 30s TTL keeps it cheap while still
 *     bounding staleness.
 *
 * Cache is invalidated explicitly via `invalidate(userId)` whenever
 * `tokenVersion` is bumped (role change, password change, logout-all,
 * detected refresh-reuse). The guard *also* validates `tokenVersion` in
 * the JWT against the cached value, so a stale cache cannot grant access
 * after the version has been bumped on another node — once that node's
 * own cache TTL elapses, both nodes converge.
 *
 * For multi-instance deployments swap this implementation for Redis
 * with the same interface; nothing else changes.
 */
@Injectable()
export class UserContextService {
  private readonly cache = new Map<string, CacheEntry>();
  private readonly ttlMs: number;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService,
  ) {
    this.ttlMs = Number(config.get("USER_CONTEXT_TTL_SECONDS", 30)) * 1000;
  }

  async load(userId: string, tenantId: string): Promise<UserContext | null> {
    const now = Date.now();
    const cacheKey = `${tenantId}:${userId}`;
    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.value;
    }

    const user = await this.prisma.appUser.findUnique({
      where: { id: userId },
      include: {
        tenantMemberships: {
          where: { tenantId, isActive: true },
          select: { id: true },
        },
        userBranchRoles: {
          where: { tenantId },
          select: { branchId: true, role: true, roleId: true },
        },
      },
    });
    if (!user) {
      this.cache.delete(cacheKey);
      return null;
    }
    if (user.tenantMemberships.length === 0) {
      this.cache.delete(cacheKey);
      return null;
    }

    const value: UserContext = {
      userId: user.id,
      tenantId,
      email: user.email,
      fullName: user.fullName,
      isActive: user.isActive,
      tokenVersion: user.tokenVersion,
      branchRoles: user.userBranchRoles.map((entry) => ({
        branchId: entry.branchId,
        role: entry.role,
        roleId: entry.roleId,
      })),
    };
    this.cache.set(cacheKey, { value, expiresAt: now + this.ttlMs });
    return value;
  }

  /**
   * The counter staff session a PIN-opened login belongs to, while it is open. Never cached: a
   * colleague signing in at that counter must end the login at once.
   */
  openCounterSession(
    counterSessionId: string,
    userId: string,
    tenantId: string,
  ): Promise<{ branchId: string } | null> {
    return this.prisma.terminalStaffSession.findFirst({
      where: {
        id: counterSessionId,
        tenantId,
        staffUserId: userId,
        closedAt: null,
      },
      select: { branchId: true },
    });
  }

  invalidate(userId: string): void {
    for (const key of this.cache.keys()) {
      if (key.endsWith(`:${userId}`)) this.cache.delete(key);
    }
  }

  /** Test/diagnostic helper. */
  clearAll(): void {
    this.cache.clear();
  }
}
