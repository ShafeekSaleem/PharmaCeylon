import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { RoleName } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { TenantTransactionContext } from "../prisma/tenant-transaction-context.service";
import { tenantTransactionStorage } from "../prisma/tenant-transaction.store";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { NotificationsService, type BranchFactsCache } from "./notifications.service";
import { activeMemberIds } from "./notification-members";

/** How often condition alerts are rebuilt for everyone when nothing overrides it. */
export const DEFAULT_SCAN_INTERVAL_MS = 2 * 60_000;
/** People refreshed at the same time, so one scan never floods the database. */
export const SCAN_CONCURRENCY = 4;

/** One person's place in the scan: who they are in one pharmacy, and the branches they work at. */
export type ScanTarget = { user: RequestUser; branchIds: string[] };

/**
 * N1 #391 (PR 2): builds condition alerts (low stock, expiry, Daily work, counter telemetry) for
 * every active person at every branch they hold a role at, every 2 minutes, instead of only when
 * that person has the web open on that branch. The desktop counter, email and owners looking at
 * All branches then see alerts that are current.
 *
 * Several API servers may all run it: each person and branch is claimed through the shared
 * `notification_refresh` row (`NotificationsService.claimRefresh`), so only one server rebuilds
 * it, and a person who just opened the list is skipped until their 20 seconds are up.
 *
 * `NOTIFICATION_SCAN_INTERVAL_MS` sets the interval; 0 turns the scan off. It is off by default
 * under Jest so tests see only the alerts they make.
 */
@Injectable()
export class NotificationScanService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationScanService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly config: ConfigService,
    @Optional() private readonly tenantTx?: TenantTransactionContext,
  ) {}

  /** N1 review S6: one pharmacy's reads and writes in its own tenant transaction, as row
   *  security expects (plain calls where no context is wired, as in unit tests). */
  private inTenant<T>(tenantId: string, work: () => Promise<T>): Promise<T> {
    return this.tenantTx ? this.tenantTx.run({ tenantId }, () => work()) : work();
  }

  intervalMs(): number {
    const configured = this.config?.get<string>("NOTIFICATION_SCAN_INTERVAL_MS");
    if (configured !== undefined && configured !== "") {
      const value = Number(configured);
      return Number.isFinite(value) && value > 0 ? value : 0;
    }
    return process.env.NODE_ENV === "test" ? 0 : DEFAULT_SCAN_INTERVAL_MS;
  }

  onModuleInit(): void {
    // Unit tests reach module init with a partial Prisma stand-in: nothing to scan there.
    if (typeof this.prisma?.userBranchRole?.findMany !== "function") return;
    const interval = this.intervalMs();
    if (!interval) return;
    this.timer = setInterval(() => void this.scan(), interval);
    // Never hold the process open just to scan.
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Every active person in every pharmacy, with the active branches they hold a role at. */
  async targets(opts: { tenantId?: string } = {}): Promise<ScanTarget[]> {
    /*
     * tenant-scope: system-auth — interval scan across every tenant, not a request path. Each
     * target carries its own tenant, and every read and write the refresh makes is bound to it.
     */
    const rows = await this.prisma.userBranchRole.findMany({
      where: {
        ...(opts.tenantId ? { tenantId: opts.tenantId } : {}),
        user: { isActive: true },
        branch: { isActive: true },
      },
      select: {
        tenantId: true,
        branchId: true,
        role: true,
        roleId: true,
        user: { select: { id: true, email: true, fullName: true } },
      },
      orderBy: [{ tenantId: "asc" }, { userId: "asc" }],
    });
    // Users › Deactivate switches off the membership and keeps the roles: skip those people.
    const active = new Map<string, Set<string>>();
    for (const tenantId of new Set(rows.map((row) => row.tenantId))) {
      active.set(
        tenantId,
        await activeMemberIds(
          this.prisma,
          tenantId,
          rows.filter((row) => row.tenantId === tenantId).map((row) => row.user.id),
        ),
      );
    }
    const byPerson = new Map<string, ScanTarget>();
    for (const row of rows) {
      if (!active.get(row.tenantId)?.has(row.user.id)) continue;
      const key = `${row.tenantId}:${row.user.id}`;
      let target = byPerson.get(key);
      if (!target) {
        target = {
          user: {
            userId: row.user.id,
            tenantId: row.tenantId,
            email: row.user.email,
            fullName: row.user.fullName,
            branchRoles: [],
            authMethod: "bearer",
          },
          branchIds: [],
        };
        byPerson.set(key, target);
      }
      target.user.branchRoles.push({
        branchId: row.branchId,
        role: row.role as RoleName,
        roleId: row.roleId,
      });
      if (!target.branchIds.includes(row.branchId)) target.branchIds.push(row.branchId);
    }
    return [...byPerson.values()];
  }

  /**
   * Runs one scan and returns how many person-and-branch pairs it looked at. Never throws.
   * `tenantId` narrows it to one pharmacy (tests).
   */
  async scan(opts: { tenantId?: string } = {}): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    const started = Date.now();
    let pairs = 0;
    let failures = 0;
    try {
      await tenantTransactionStorage.exit(async () => {
        const queue = await this.targets(opts);
        // Low stock and expiry are the same for everyone at a branch: work them out once.
        const facts: BranchFactsCache = new Map();
        const worker = async () => {
          for (let target = queue.shift(); target; target = queue.shift()) {
            try {
              const { user, branchIds } = target;
              await this.inTenant(user.tenantId, () =>
                this.notifications.retireOutsideBranches(user.tenantId, user.userId, branchIds),
              );
            } catch (error) {
              failures += 1;
              this.logger.warn(
                `Couldn't close old-branch notifications for user ${target.user.userId}: ${
                  error instanceof Error ? error.message : String(error)
                }`,
              );
            }
            for (const branchId of target.branchIds) {
              pairs += 1;
              try {
                const user = target.user;
                await this.inTenant(user.tenantId, () =>
                  this.notifications.refreshOperationalNotifications(user, branchId, { facts }),
                );
              } catch (error) {
                // One person's failure must not stop everyone else's alerts.
                failures += 1;
                this.logger.warn(
                  `Couldn't refresh notifications for user ${target.user.userId} at branch ${branchId}: ${
                    error instanceof Error ? error.message : String(error)
                  }`,
                );
              }
            }
          }
        };
        await Promise.all(Array.from({ length: SCAN_CONCURRENCY }, worker));
      });
      const took = Date.now() - started;
      if (failures || took > this.intervalMs() / 2) {
        this.logger.log(`Notification scan: ${pairs} person-branch pairs, ${failures} failed, ${took} ms.`);
      }
    } catch (error) {
      this.logger.error(
        `Notification scan failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      this.running = false;
    }
    return pairs;
  }
}
