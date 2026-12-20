import { BadRequestException, ForbiddenException, Injectable, Logger } from "@nestjs/common";
import type {
  WidgetInsight,
  WidgetInsightWidget,
  WidgetInsightsResponse,
} from "@pharmaceylon/shared";
import { PrismaService } from "../prisma/prisma.service";
import { AccessService } from "../security/access.service";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { AnalyticsService } from "../analytics/analytics.service";
import { ReportsService } from "../reports/reports.service";
import {
  addDays,
  businessDateKey,
  businessToday,
  safeTimeZone,
} from "../common/business-date.util";
import { creditSaleBalances, receivablesByAge } from "../customers/receivables";
import {
  assertDailyWorkBranchesScopeEligible,
  branchIncludedInOverview,
  distinctOverviewBranchIds,
} from "./daily-work-branches-scope";
import { DailyWorkService } from "./daily-work.service";
import { DailyWorkQueryDto } from "./dto/daily-work-query.dto";
import { ManagementInsightsService } from "./management-insights.service";
import { profitSummary } from "./management-rules";
import {
  approvalsInsights,
  branchInsights,
  counterInsights,
  deliveryInsights,
  moneyInsights,
  prioritiesInsights,
  salesInsights,
  stockInsights,
  type DayValue,
  type InsightScope,
  type WorkRow,
} from "./widget-insight-rules";

type Branch = { id: string; name: string; timezone: string };
type Actor = { has(permission: string): boolean };
type SalesPulse = Awaited<ReturnType<AnalyticsService["salesPulse"]>>;

/** Run `fn` over `items` four at a time, like the management overview does. */
async function bounded<T, U>(items: T[], fn: (input: T) => Promise<U>): Promise<U[]> {
  const result: U[] = [];
  for (let i = 0; i < items.length; i += 4)
    result.push(...(await Promise.all(items.slice(i, i + 4).map(fn))));
  return result;
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/**
 * Widget insights (Dec 20, 2026): reads each dashboard widget's figures for one branch or every
 * branch the viewer oversees, and turns them into the short notes under each widget. A widget the
 * viewer can't see at every branch in scope is left out, and one rule failing never stops the rest.
 */
/** How long a person's notes are kept before the next ask works them out again. */
export const WIDGET_INSIGHTS_CACHE_MS = 60_000;

@Injectable()
export class WidgetInsightsService {
  private readonly logger = new Logger(WidgetInsightsService.name);

  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
    private readonly analytics: AnalyticsService,
    private readonly reports: ReportsService,
    private readonly work: DailyWorkService,
    private readonly management: ManagementInsightsService,
  ) {}

  /**
   * The last answer for each person, branch and scope, kept for a minute, and the one being worked
   * out now. The dashboard asks again on every refresh (page load, focus, its 60-second timer), and
   * working the notes out reads every widget's figures, which took 10 to 30 seconds on the test
   * server. Without this each new ask started over, so the notes often never arrived (Dec 20).
   */
  private readonly cache = new Map<string, { at: number; answer: Promise<WidgetInsightsResponse> }>();

  async read(user: RequestUser, branchId: string, scopeParam: string): Promise<WidgetInsightsResponse> {
    const key = `${user.tenantId}:${user.userId}:${branchId}:${scopeParam}`;
    const now = Date.now();
    for (const [old, entry] of this.cache) {
      if (now - entry.at >= WIDGET_INSIGHTS_CACHE_MS) this.cache.delete(old);
    }
    const kept = this.cache.get(key);
    if (kept) return kept.answer;
    const answer = this.compute(user, branchId, scopeParam).then(
      (result) => {
        const ms = Date.now() - now;
        if (ms > 5_000) this.logger.log(`Widget insights took ${ms} ms`);
        return result;
      },
      (error: unknown) => {
        // A refusal or a failure is never kept: the next ask tries again.
        this.cache.delete(key);
        throw error;
      },
    );
    this.cache.set(key, { at: now, answer });
    return answer;
  }

  private async compute(
    user: RequestUser,
    branchId: string,
    scopeParam: string,
  ): Promise<WidgetInsightsResponse> {
    if (scopeParam !== "branch" && scopeParam !== "branches")
      throw new BadRequestException("scope must be branch or branches");
    const scope: InsightScope = scopeParam;
    if (scope === "branches") assertDailyWorkBranchesScopeEligible(user);
    else if (!branchIncludedInOverview(user, branchId)) throw new ForbiddenException();
    const { tenantId } = user;
    const ids = scope === "branches" ? distinctOverviewBranchIds(user) : [branchId];
    const branches = await this.db.branch.findMany({
      where: { tenantId, isActive: true, id: { in: ids } },
      select: { id: true, name: true, timezone: true },
      orderBy: { name: "asc" },
    });
    if (!branches.length) throw new ForbiddenException();
    const actors = await bounded(branches, (b) => this.access.resolve(user, b.id));
    const everywhere = (...keys: string[]) =>
      actors.every((actor: Actor) => keys.every((key) => actor.has(key)));
    const now = new Date();
    const tenant = await this.db.tenant.findUnique({
      where: { id: tenantId },
      select: { timezone: true },
    });
    const timezone = safeTimeZone(tenant?.timezone ?? branches[0].timezone);
    /** An owner looking at every active branch: tenant-wide reads match the cards exactly. */
    const wholeBusiness =
      scope === "branches" &&
      user.branchRoles.some((role) => role.role === "owner") &&
      (await this.db.branch.count({ where: { tenantId, isActive: true } })) === branches.length;

    const widgets: WidgetInsightsResponse["widgets"] = {};
    const run = async (widget: WidgetInsightWidget, fn: () => Promise<WidgetInsight[]>) => {
      try {
        const insights = await fn();
        if (insights.length) widgets[widget] = insights;
      } catch (error) {
        this.logger.warn(`Widget insights for ${widget} failed: ${(error as Error).message}`);
      }
    };

    const workRows = await this.workRows(user, branches).catch((error: Error) => {
      this.logger.warn(`Widget insights could not read Daily work: ${error.message}`);
      return null;
    });
    const canAnalytics = everywhere("analytics.view");

    await Promise.all([
      run("priorities", async () => {
        if (!workRows) return [];
        const overdueWeekAgo = await this.overdueTrend(tenantId, user.userId, branches, workRows, now);
        return prioritiesInsights({ scope, rows: workRows, now, overdueWeekAgo });
      }),
      run("approvals", async () =>
        workRows ? approvalsInsights({ scope, rows: workRows, now }) : [],
      ),
      run("salesTrend", async () =>
        canAnalytics ? this.salesTrend(tenantId, scope, branches, timezone, now) : [],
      ),
      run("stockHealth", async () =>
        canAnalytics && everywhere("inventory.view")
          ? this.stockHealth(tenantId, scope, branches, wholeBusiness, timezone, now, {
              costs: everywhere("costs.view"),
              reports: everywhere("reports.view"),
            })
          : [],
      ),
      run("moneyToday", async () =>
        canAnalytics && everywhere("reports.view")
          ? this.money(tenantId, branches, wholeBusiness, now, {
              invoices: actors.every(
                (actor: Actor) => actor.has("purchasing.invoice") || actor.has("suppliers.pay"),
              ),
            })
          : [],
      ),
      run("branchPerformance", async () =>
        scope === "branches" && canAnalytics
          ? this.branchPerformance(user, branchId, branches, timezone, now, {
              targets: everywhere("analytics.manage_targets"),
            })
          : [],
      ),
      run("counters", async () =>
        everywhere("tenant.management") ? this.counters(tenantId, branches, now) : [],
      ),
      run("deliveries", async () =>
        everywhere("purchasing.view") ? this.deliveries(tenantId, branches, now) : [],
      ),
    ]);

    return { asOf: now.toISOString(), scope, branches: branches.length, widgets };
  }

  // ── Daily work ───────────────────────────────────────────────────────────────────────────

  private async workRows(user: RequestUser, branches: Branch[]): Promise<WorkRow[]> {
    const lists = await bounded(branches, async (branch) => {
      const query = Object.assign(new DailyWorkQueryDto(), { filter: "all", page: 1 });
      const response = await this.work.get(user, branch.id, query, {
        snapshot: true,
        facts: false,
      });
      return response.items.map(
        (item): WorkRow => ({
          branchId: branch.id,
          branchName: branch.name,
          kind: item.kind,
          title: item.title,
          overdue: item.overdue,
          approval: item.approval,
          createdAt: item.createdAt,
          dueAt: item.assignmentDueAt ?? item.dueAt,
          hasAssignee: item.assignee != null,
          canAssign: item.canAssign,
        }),
      );
    });
    return lists.flat();
  }

  /**
   * Writes today's overdue count per branch for this person, and returns their own count for the
   * scope from about a week ago (6 to 8 days back, nearest to 7), or null while there is no such
   * day yet for every branch. Per person: the rows are the tasks this person may see, so their
   * count is only ever compared with their own (PR 518 review).
   */
  private async overdueTrend(
    tenantId: string,
    userId: string,
    branches: Branch[],
    rows: WorkRow[],
    now: Date,
  ): Promise<number | null> {
    await bounded(branches, async (branch) => {
      const day = businessToday(safeTimeZone(branch.timezone), now);
      const overdue = rows.filter((row) => row.branchId === branch.id && row.overdue).length;
      await this.db.dailyWorkOverdueCount.upsert({
        where: { tenantId_branchId_userId_day: { tenantId, branchId: branch.id, userId, day } },
        create: { tenantId, branchId: branch.id, userId, day, overdue },
        update: { overdue },
      });
    });
    let total = 0;
    for (const branch of branches) {
      const today = businessToday(safeTimeZone(branch.timezone), now);
      const earlier = await this.db.dailyWorkOverdueCount.findMany({
        where: {
          tenantId,
          branchId: branch.id,
          userId,
          day: { gte: addDays(today, -8), lte: addDays(today, -6) },
        },
        select: { day: true, overdue: true },
      });
      if (!earlier.length) return null;
      const target = addDays(today, -7).getTime();
      earlier.sort(
        (a, b) => Math.abs(a.day.getTime() - target) - Math.abs(b.day.getTime() - target),
      );
      total += earlier[0].overdue;
    }
    return total;
  }

  // ── Sales ────────────────────────────────────────────────────────────────────────────────

  private async pulses(tenantId: string, branches: Branch[], mix: "today" | "this_month") {
    return bounded(branches, (b) => this.analytics.salesPulse(tenantId, 7, mix, b.id, mix === "today"));
  }

  private async salesTrend(
    tenantId: string,
    scope: InsightScope,
    branches: Branch[],
    timezone: string,
    now: Date,
  ): Promise<WidgetInsight[]> {
    const pulses = await this.pulses(tenantId, branches, "today");
    const days = mergeDays(pulses.map((p) => p.salesTrend.map(({ date, value }) => ({ date: date as string, value }))));
    const previous = mergeDays(pulses.map((p) => (p as SalesPulse & { previousSalesTrend?: DayValue[] }).previousSalesTrend ?? []));
    const perf = await this.analytics.branchPerformance(tenantId);
    const inScope = perf.branches.filter((row) => branches.some((b) => b.id === row.branchId));
    const targeted = inScope.filter((row) => row.targetAmount != null && row.targetAmount > 0);
    const month = targeted.length
      ? {
          sales: sum(targeted.map((row) => row.monthSales)),
          target: sum(targeted.map((row) => row.targetAmount ?? 0)),
          elapsed: monthElapsed(timezone, now),
          label: monthLabel(timezone, now),
        }
      : null;
    const perBranch = branches.map((branch, i) => {
      const trend = pulses[i].salesTrend;
      const before = (pulses[i] as SalesPulse & { previousSalesTrend?: DayValue[] }).previousSalesTrend ?? [];
      // The last 6 full days: today is still running.
      const full = (list: Array<{ value: number }>) => sum(list.slice(0, -1).map((d) => d.value));
      return { name: branch.name, current: full(trend), previous: full(before) };
    });
    return salesInsights({ scope, days, previous, month, branches: perBranch });
  }

  // ── Stock ────────────────────────────────────────────────────────────────────────────────

  private async stockHealth(
    tenantId: string,
    scope: InsightScope,
    branches: Branch[],
    wholeBusiness: boolean,
    timezone: string,
    now: Date,
    can: { costs: boolean; reports: boolean },
  ): Promise<WidgetInsight[]> {
    const ids = branches.map((b) => b.id);
    const snapshots = wholeBusiness
      ? [await this.analytics.opsSnapshot(tenantId, null)]
      : await bounded(branches, (b) => this.analytics.opsSnapshot(tenantId, b.id));
    const improvement = wholeBusiness
      ? [await this.analytics.inventoryImprovement(tenantId, null, 7)]
      : await bounded(branches, (b) => this.analytics.inventoryImprovement(tenantId, b.id, 7));
    const reorder = await bounded(branches, (b) => this.analytics.reorderRecommendations(tenantId, b.id));
    const recs = reorder.flatMap((r) => r.items);
    const today = businessToday(timezone, now);

    const demand = await this.db.$queryRaw<Array<{ name: string; units: number }>>`
      WITH sold AS (
        SELECT s.branch_id, i.product_id, SUM(i.qty)::int AS units
        FROM sale_item i JOIN sale s ON i.sale_id = s.id AND i.tenant_id = s.tenant_id
        WHERE s.tenant_id = ${tenantId}::uuid AND s.branch_id = ANY(${ids}::uuid[])
          AND s.status IN ('posted', 'partially_refunded')
          AND s.sold_at >= ${addDays(now, -28)}
        GROUP BY s.branch_id, i.product_id
      ), stock AS (
        SELECT bs.branch_id, bs.product_id,
          COALESCE(SUM(GREATEST(bs.on_hand_qty - bs.quarantined_qty - bs.reserved_qty, 0))
            FILTER (WHERE b.expiry_date >= ${today} AND NOT b.needs_expiry_review AND NOT b.is_quarantined), 0)::int AS available
        FROM batch_stock bs JOIN batch b ON b.id = bs.batch_id
        WHERE bs.tenant_id = ${tenantId}::uuid AND bs.branch_id = ANY(${ids}::uuid[])
        GROUP BY bs.branch_id, bs.product_id
      )
      SELECT p.name, sold.units
      FROM sold
      JOIN product p ON p.id = sold.product_id AND p.tenant_id = ${tenantId}::uuid
      LEFT JOIN stock ON stock.branch_id = sold.branch_id AND stock.product_id = sold.product_id
      WHERE p.is_active AND p.range_status = 'RANGED' AND sold.units > 0
        AND COALESCE(stock.available, 0) <= 0
      ORDER BY sold.units DESC, p.name`;

    let expiring: { value: number; batches: number } | null = null;
    let dead: { value: number; items: number } | null = null;
    if (can.costs) {
      const rows = await this.db.$queryRaw<Array<{ value: string | null; batches: number }>>`
        SELECT SUM(GREATEST(bs.on_hand_qty - bs.quarantined_qty, 0) * b.cost_price)::text AS value,
               COUNT(*) FILTER (WHERE bs.on_hand_qty - bs.quarantined_qty > 0)::int AS batches
        FROM batch_stock bs JOIN batch b ON b.id = bs.batch_id
        WHERE bs.tenant_id = ${tenantId}::uuid AND bs.branch_id = ANY(${ids}::uuid[])
          AND NOT b.needs_expiry_review
          AND b.expiry_date >= ${today} AND b.expiry_date <= ${addDays(today, 30)}`;
      expiring = { value: Number(rows[0]?.value ?? 0), batches: rows[0]?.batches ?? 0 };
      if (can.reports) {
        const lists = wholeBusiness
          ? [await this.reports.deadStock(tenantId, null, 90)]
          : await bounded(branches, (b) => this.reports.deadStock(tenantId, b.id, 90));
        const items = lists.flatMap((list) => list.items);
        dead = { value: sum(items.map((item) => Number(item.value))), items: items.length };
      }
    }
    return stockInsights({
      scope,
      lowNoOrder: recs.filter((r) => r.reason === "below_or_at_reorder_level").length,
      shortWithOrder: recs.filter((r) => r.reason === "short_despite_open_order").length,
      overduePos: sum(snapshots.map((s) => s.overduePos)),
      controlledLow: sum(snapshots.map((s) => s.controlledLowStock)),
      controlledNearExpiry: sum(snapshots.map((s) => s.controlledNearExpiry)),
      attention: {
        now: sum(improvement.map((i) => i.attentionNow)),
        before: sum(improvement.map((i) => i.attentionPrev)),
      },
      stockoutDemand: {
        items: demand.length,
        units: sum(demand.map((d) => d.units)),
        top: demand[0]?.name ?? null,
      },
      expiring,
      dead,
    });
  }

  // ── Money ────────────────────────────────────────────────────────────────────────────────

  private async money(
    tenantId: string,
    branches: Branch[],
    wholeBusiness: boolean,
    now: Date,
    can: { invoices: boolean },
  ): Promise<WidgetInsight[]> {
    const snapshots = wholeBusiness
      ? [await this.analytics.financialSnapshot(tenantId, null)]
      : await bounded(branches, (b) => this.analytics.financialSnapshot(tenantId, b.id));
    const today = await this.pulses(tenantId, branches, "today");
    const month = await this.pulses(tenantId, branches, "this_month");
    const fullDays = sum(today.map((p) => sum(p.salesTrend.slice(0, -1).map((d) => d.value))));
    const credit = (pulses: SalesPulse[]) => {
      const all = sum(pulses.flatMap((p) => p.paymentMix.map((m) => m.value)));
      const onCredit = sum(pulses.flatMap((p) => p.paymentMix.filter((m) => m.method === "credit").map((m) => m.value)));
      return { all, share: all > 0 ? onCredit / all : 0 };
    };
    const todayMix = credit(today);
    const monthMix = credit(month);

    const balances = (
      await bounded(branches, (b) =>
        creditSaleBalances(this.db, tenantId, { branchId: b.id, onlyUnpaid: true }),
      )
    ).flat();
    const over60 = receivablesByAge(balances, now).over60;
    const oldByCustomer = new Map<string, number>();
    for (const sale of balances) {
      const owed = Number(sale.unpaid);
      if (owed > 0 && now.getTime() - sale.soldAt.getTime() > 60 * 24 * 60 * 60 * 1000)
        oldByCustomer.set(sale.customerId, (oldByCustomer.get(sale.customerId) ?? 0) + owed);
    }
    const [topId, topAmount] = [...oldByCustomer.entries()].sort((a, b) => b[1] - a[1])[0] ?? [];
    const topCustomer = topId
      ? await this.db.customer.findFirst({
          where: { tenantId, id: topId },
          select: { fullName: true },
        })
      : null;

    const marginToday = profitSummary(
      (
        await bounded(branches, (b) =>
          this.reports.marginByProduct(tenantId, b.id, 1, undefined, { businessDays: true }),
        )
      ).flat(),
    );
    const margin30 = profitSummary(
      (await bounded(branches, (b) => this.reports.marginByProduct(tenantId, b.id, 30))).flat(),
    );
    return moneyInsights({
      payablesOverdue: sum(snapshots.map((s) => s.payablesDue.overdue)),
      payablesNextSevenDays: sum(snapshots.map((s) => s.payablesDue.nextSevenDays)),
      averageDailySales: fullDays / 6,
      receivablesOver60: wholeBusiness
        ? sum(snapshots.map((s) => s.receivablesAge.over60))
        : over60,
      oldCredit: {
        customers: oldByCustomer.size,
        top: topCustomer && topAmount != null ? { name: topCustomer.fullName, amount: topAmount } : null,
      },
      creditShare: { today: todayMix.share, month: monthMix.share, todayTotal: todayMix.all },
      margin: {
        today: marginToday.margin,
        todayRevenue: marginToday.revenue,
        last30: margin30.margin,
      },
      canViewInvoices: can.invoices,
    });
  }

  // ── Branch performance (all branches) ────────────────────────────────────────────────────

  private async branchPerformance(
    user: RequestUser,
    branchId: string,
    branches: Branch[],
    timezone: string,
    now: Date,
    can: { targets: boolean },
  ): Promise<WidgetInsight[]> {
    const perf = await this.analytics.branchPerformance(user.tenantId);
    const rows = branches.map((branch) => {
      const row = perf.branches.find((r) => r.branchId === branch.id);
      return {
        id: branch.id,
        name: branch.name,
        monthSales: row?.monthSales ?? 0,
        target: row?.targetAmount ?? null,
      };
    });
    const checkIns = await this.db.terminalCheckIn.groupBy({
      by: ["branchId"],
      where: { tenantId: user.tenantId, branchId: { in: branches.map((b) => b.id) } },
      _max: { lastSeenAt: true },
    });
    const silent = branches.flatMap((branch) => {
      const last = checkIns.find((c) => c.branchId === branch.id)?._max.lastSeenAt;
      if (!last) return [];
      const hour = Number(
        new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: safeTimeZone(branch.timezone) }).format(now),
      );
      const hours = Math.floor((now.getTime() - last.getTime()) / 3_600_000);
      return hour >= 9 && hour < 20 && hours >= 2 && hours < 72 ? [{ name: branch.name, hours }] : [];
    });
    let transfers: { count: number; receiver: string; donor: string } | null = null;
    try {
      const result = await this.management.read(user, branchId, "branches", "redistribution");
      const suggestions = (result.data as unknown as { suggestions: Array<{ receiver: { name: string }; donor: { name: string } }> }).suggestions;
      if (suggestions.length) {
        const pair = `${suggestions[0].receiver.name}→${suggestions[0].donor.name}`;
        const same = suggestions.filter((s) => `${s.receiver.name}→${s.donor.name}` === pair);
        transfers = { count: same.length, receiver: suggestions[0].receiver.name, donor: suggestions[0].donor.name };
      }
    } catch {
      // Transfers need their own permissions and fresh counter data; leave them out otherwise.
    }
    return branchInsights({
      rows,
      elapsed: monthElapsed(timezone, now),
      monthLabel: monthLabel(timezone, now),
      canSetTargets: can.targets,
      silent,
      transfers,
    });
  }

  // ── Counters, deliveries ─────────────────────────────────────────────────────────────────

  private async counters(tenantId: string, branches: Branch[], now: Date): Promise<WidgetInsight[]> {
    const ids = branches.map((b) => b.id);
    const checkIns = await this.db.terminalCheckIn.findMany({
      where: { tenantId, branchId: { in: ids }, enrollment: { revokedAt: null } },
      select: { health: true },
    });
    let sales = 0;
    let totalMinor = 0;
    let counters = 0;
    let oldest = 0;
    for (const { health } of checkIns) {
      const unsent = (health as { unsyncedSales?: { count?: number; totalMinor?: number; reportedAt?: number } } | null)
        ?.unsyncedSales;
      if (!unsent?.count) continue;
      sales += unsent.count;
      totalMinor += unsent.totalMinor ?? 0;
      counters += 1;
      if (unsent.reportedAt) oldest = Math.max(oldest, Math.floor((now.getTime() - unsent.reportedAt) / 60_000));
    }
    const shifts = await this.db.tillShift.findMany({
      where: {
        tenantId,
        branchId: { in: ids },
        closedAt: { gte: new Date(now.getTime() - 24 * 3_600_000) },
        closingCashCountMinor: { not: null },
        expectedCashMinor: { not: null },
      },
      select: { shiftNumber: true, closingCashCountMinor: true, expectedCashMinor: true },
    });
    const shortShifts = shifts
      .map((s) => ({ shiftNumber: s.shiftNumber, varianceMinor: (s.closingCashCountMinor ?? 0) - (s.expectedCashMinor ?? 0) }))
      .filter((s) => s.varianceMinor !== 0);
    return counterInsights({
      unsent: sales ? { sales, totalMinor, counters, oldestMinutes: oldest } : null,
      shortShifts,
    });
  }

  private async deliveries(tenantId: string, branches: Branch[], now: Date): Promise<WidgetInsight[]> {
    const late: Array<{ supplier: string; daysLate: number }> = [];
    for (const branch of branches) {
      const today = businessToday(safeTimeZone(branch.timezone), now);
      const orders = await this.db.purchaseOrder.findMany({
        where: {
          tenantId,
          branchId: branch.id,
          status: { in: ["issued", "partially_received"] },
          expectedOn: { lt: today },
        },
        select: { expectedOn: true, supplier: { select: { name: true } } },
      });
      for (const order of orders)
        late.push({
          supplier: order.supplier.name,
          daysLate: Math.round((today.getTime() - order.expectedOn!.getTime()) / 86_400_000),
        });
    }
    return deliveryInsights({ late });
  }
}

/** Sum day-by-day series from several branches, keeping the first series' dates and order. */
export function mergeDays(series: DayValue[][]): DayValue[] {
  const first = series[0] ?? [];
  return first.map((day, i) => ({
    date: day.date,
    value: sum(series.map((list) => list[i]?.value ?? 0)),
  }));
}

/** Share of the calendar month gone, in the business's own time zone. */
export function monthElapsed(timezone: string, now: Date): number {
  const key = businessDateKey(timezone, now);
  const [year, month, day] = key.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: timezone }).format(now),
  );
  return Math.min(1, (day - 1 + hour / 24) / daysInMonth);
}

export function monthLabel(timezone: string, now: Date): string {
  return new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: timezone }).format(now);
}
