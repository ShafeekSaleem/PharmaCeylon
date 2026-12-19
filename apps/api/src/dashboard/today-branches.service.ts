import { BadRequestException, HttpException, Injectable, Logger } from "@nestjs/common";
import {
  TODAY_BRANCHES_MAX,
  type DashboardTodayBranch,
  type DashboardTodayBranches,
  type TodayBranchPart,
} from "@pharmaceylon/shared";
import { AccessService } from "../security/access.service";
import { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { TerminalEnrollmentService } from "../terminals/terminal-enrollment.service";
import {
  assertDailyWorkBranchesScopeEligible,
  distinctOverviewBranchIds,
} from "./daily-work-branches-scope";
import { DailyWorkService } from "./daily-work.service";
import { DashboardMetricsService } from "./dashboard-metrics.service";

/** The permission each part needs at a branch, the same one its own endpoint asks for. */
const PART_PERMISSION: Partial<Record<TodayBranchPart, string>> = {
  sales: "sales.view",
  counters: "tenant.management",
  stock: "inventory.view",
};

/** A refusal (no access, or the branch is gone) leaves a part out; anything else is reported. */
function isRefusal(error: unknown): boolean {
  if (!(error instanceof HttpException)) return false;
  const status = error.getStatus();
  return status === 403 || status === 404;
}

/**
 * Phone app review, Phase 1 item 1: the Today tab's "All branches" view in one read.
 *
 * The phone used to make four reads per branch every minute (performance-today, counters,
 * stock-metrics and work/done), so three branches cost twelve requests and woke the database
 * twelve times. This reads the same parts on the server, with the same rules:
 *
 * - only owners and managers of two or more branches (as `performance-today` and the Daily work
 *   overview require), and only branches where the caller is an owner or manager;
 * - each part only where the caller holds that part's permission at that branch;
 * - a part the caller may not see is `null`; a part that failed for another reason is named in
 *   `failed` and the rest still come back.
 */
@Injectable()
export class TodayBranchesService {
  private readonly logger = new Logger(TodayBranchesService.name);

  constructor(
    private readonly access: AccessService,
    private readonly metrics: DashboardMetricsService,
    private readonly work: DailyWorkService,
    private readonly counters: TerminalEnrollmentService,
  ) {}

  async read(user: RequestUser, requested?: readonly string[]): Promise<DashboardTodayBranches> {
    assertDailyWorkBranchesScopeEligible(user);
    const overview = distinctOverviewBranchIds(user);
    if (requested && requested.length > TODAY_BRANCHES_MAX) {
      throw new BadRequestException(`At most ${TODAY_BRANCHES_MAX} branches in one read`);
    }
    // Branches outside the caller's overview are left out, never refused one by one, so a stale
    // list on the phone still gets the branches it may see.
    const allowed = new Set(overview);
    const branchIds = requested
      ? [...new Set(requested)].filter((id) => allowed.has(id))
      : overview.slice(0, TODAY_BRANCHES_MAX);

    const branches: DashboardTodayBranch[] = [];
    // One branch at a time keeps the database to a few queries at once on a small plan.
    for (const branchId of branchIds) branches.push(await this.readBranch(user, branchId));
    return { asOf: new Date().toISOString(), branches };
  }

  private async readBranch(user: RequestUser, branchId: string): Promise<DashboardTodayBranch> {
    const actor = await this.access.resolve(user, branchId);
    const may = (part: TodayBranchPart) => {
      const key = PART_PERMISSION[part];
      return key === undefined || actor.has(key);
    };

    const [sales, counters, stock, done] = await Promise.allSettled([
      may("sales")
        ? this.metrics.performanceToday(user, branchId, { month: true }).then((row) => ({
            total: row.sales,
            count: row.completed,
            dailyTarget: row.dailyTarget,
            monthlyTarget: "monthlyTarget" in row ? row.monthlyTarget : null,
            monthTotal: "monthSales" in row ? row.monthSales : null,
          }))
        : Promise.resolve(null),
      may("counters") ? this.counters.listCounters(user, branchId) : Promise.resolve(null),
      may("stock") ? this.metrics.stockMetrics(user, branchId) : Promise.resolve(null),
      this.work.doneToday(user, branchId).then((row) => row.count),
    ]);

    const failed: TodayBranchPart[] = [];
    const settled = { sales, counters, stock, done } as const;
    for (const part of Object.keys(settled) as TodayBranchPart[]) {
      const result = settled[part];
      if (result.status === "fulfilled" || isRefusal(result.reason)) continue;
      failed.push(part);
      this.logger.warn(
        `Today read failed for ${part} at branch ${branchId}: ${
          result.reason instanceof Error ? result.reason.message : String(result.reason)
        }`,
      );
    }

    return {
      branchId,
      sales: sales.status === "fulfilled" ? sales.value : null,
      counters: counters.status === "fulfilled" ? counters.value : null,
      stock: stock.status === "fulfilled" ? stock.value : null,
      doneCount: done.status === "fulfilled" ? done.value : null,
      failed,
    };
  }
}
