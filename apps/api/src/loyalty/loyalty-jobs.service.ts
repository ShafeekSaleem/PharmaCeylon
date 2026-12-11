import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { LoyaltyMemberStatus } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { tenantTransactionStorage } from "../prisma/tenant-transaction.store";
import { LoyaltyEarningService } from "./loyalty-earning.service";
import { LoyaltyService } from "./loyalty.service";

/** How often the loyalty housekeeping runs. It also runs once when the API starts. */
const RUN_INTERVAL_MS = 6 * 60 * 60_000;
/** Members read per page while walking a pharmacy's programme. */
const PAGE = 500;

export type LoyaltyRunSummary = {
  tenants: number;
  expiredPoints: number;
  upgrades: number;
  downgrades: number;
  overridesEnded: number;
};

/**
 * C1 #397 phase 2: the loyalty housekeeping. For every pharmacy with the programme switched on it
 * expires points whose date has passed, ends hand-set tiers at their end date, refreshes each
 * member's 12-month spend and visits (sales fall out of the window, replayed offline sales come
 * in), moves up anyone who now qualifies, and runs the monthly downgrade review for members whose
 * hold has ended. Each step is safe to run twice: lots expire once, and a member drops at most
 * one tier per calendar month.
 */
@Injectable()
export class LoyaltyJobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LoyaltyJobsService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly loyalty: LoyaltyService,
    private readonly earning: LoyaltyEarningService,
  ) {}

  onModuleInit(): void {
    // Unit tests reach module init with a partial Prisma stand-in: nothing to run there.
    if (typeof this.prisma?.loyaltyProgram?.findMany !== "function") return;
    void this.run();
    this.timer = setInterval(() => void this.run(), RUN_INTERVAL_MS);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** One pass over every pharmacy with loyalty on. Never throws. `tenantId` narrows it (tests). */
  async run(opts: { tenantId?: string; now?: Date } = {}): Promise<LoyaltyRunSummary> {
    const summary: LoyaltyRunSummary = { tenants: 0, expiredPoints: 0, upgrades: 0, downgrades: 0, overridesEnded: 0 };
    if (this.running) return summary;
    this.running = true;
    try {
      /*
       * tenant-scope: system-auth — scheduled housekeeping across every pharmacy, not a request
       * path. Each member is then changed in its own transaction filtered by tenant.
       */
      await tenantTransactionStorage.exit(async () => {
        const programs = await this.prisma.loyaltyProgram.findMany({
          where: { enabled: true, ...(opts.tenantId ? { tenantId: opts.tenantId } : {}) },
          select: { tenantId: true },
        });
        for (const { tenantId } of programs) {
          try {
            const result = await this.runForTenant(tenantId, opts.now ?? new Date());
            summary.tenants += 1;
            summary.expiredPoints += result.expiredPoints;
            summary.upgrades += result.upgrades;
            summary.downgrades += result.downgrades;
            summary.overridesEnded += result.overridesEnded;
          } catch (error) {
            // One pharmacy's failure must not stop the others.
            this.logger.warn(
              `Loyalty housekeeping failed for tenant ${tenantId}: ${error instanceof Error ? error.message : String(error)}`,
            );
          }
        }
      });
      if (summary.expiredPoints || summary.upgrades || summary.downgrades || summary.overridesEnded) {
        this.logger.log(
          `Loyalty housekeeping: ${summary.expiredPoints} points expired, ${summary.upgrades} up, ${summary.downgrades} down, ${summary.overridesEnded} hand-set tiers ended.`,
        );
      }
    } catch (error) {
      this.logger.error(`Loyalty housekeeping failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.running = false;
    }
    return summary;
  }

  /** The pass for one pharmacy. */
  async runForTenant(tenantId: string, now: Date): Promise<Omit<LoyaltyRunSummary, "tenants">> {
    const expired = await this.loyalty.expireDue(tenantId, now);
    let upgrades = 0;
    let downgrades = 0;
    let overridesEnded = 0;
    let cursor: string | undefined;
    for (;;) {
      const page = await this.prisma.customerLoyalty.findMany({
        where: { tenantId, status: LoyaltyMemberStatus.active },
        select: { id: true },
        orderBy: { id: "asc" },
        take: PAGE,
        ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      });
      if (page.length === 0) break;
      for (const { id } of page) {
        const moved = await this.prisma.$transaction(async (tx) => {
          await this.loyalty.lockMember(tx, tenantId, id);
          const before = await tx.customerLoyalty.findUniqueOrThrow({
            where: { tenantId_id: { tenantId, id } },
            select: { tierId: true },
          });
          const ended = await this.earning.endOverride(tx, tenantId, id, now);
          const standing = await this.earning.refreshStanding(tx, tenantId, id, { now });
          const up = Boolean(before.tierId) && standing.tierId !== before.tierId;
          const down = up ? false : await this.earning.reviewDowngrade(tx, tenantId, id, now);
          return { ended, up, down };
        });
        if (moved.ended) overridesEnded += 1;
        if (moved.up) upgrades += 1;
        if (moved.down) downgrades += 1;
      }
      cursor = page[page.length - 1]!.id;
      if (page.length < PAGE) break;
    }
    return { expiredPoints: expired.points, upgrades, downgrades, overridesEnded };
  }
}
