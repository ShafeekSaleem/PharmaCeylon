import { BadRequestException, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type {
  OwnerWeekly,
  OwnerWeeklyBranch,
  OwnerWeeklyMargin,
  OwnerWeeklySlowMover,
  OwnerWeeklyTopSeller,
} from "@pharmaceylon/shared";
import {
  addDays,
  businessDateKey,
  dateKeyToUtc,
  safeTimeZone,
  startOfBusinessDay,
} from "../../common/business-date.util";
import { PrismaService } from "../../prisma/prisma.service";
import { AccessService } from "../../security/access.service";
import type { RequestUser } from "../../security/interfaces/authenticated-request.interface";
import { assertOwnerOrManager, ownerBranches } from "../owner-scope";

/** How many weeks before the current one the report goes back. */
export const WEEKLY_MAX_WEEKS_BACK = 12;
/** A slow mover has had no sale in this many days, up to the end of the week. */
export const SLOW_MOVER_DAYS = 28;
const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** `key` moved by `days` days. */
export function shiftDateKey(key: string, days: number): string {
  return addDays(dateKeyToUtc(key), days).toISOString().slice(0, 10);
}

/** The Monday of the Monday-to-Sunday week `key` falls in. */
export function mondayOf(key: string): string {
  const weekday = dateKeyToUtc(key).getUTCDay();
  return shiftDateKey(key, -((weekday + 6) % 7));
}

function isDateKey(key: string): boolean {
  if (!DATE_KEY.test(key)) return false;
  try {
    dateKeyToUtc(key);
    return true;
  } catch {
    return false;
  }
}

const round2 = (value: number) => Math.round(value * 100) / 100;

/** "Panadol 500mg": the strength after the name, unless the name already carries it. */
function productName(name: string, strength: string | null): string {
  const extra = strength?.trim();
  if (!extra || name.toLowerCase().includes(extra.toLowerCase())) return name;
  return `${name} ${extra}`;
}

type BranchWindow = { id: string; from: Date; to: Date };

type TopRow = { product_id: string; name: string; strength: string | null; units: number; revenue: number };

type SlowRow = {
  product_id: string;
  name: string;
  strength: string | null;
  on_hand: number;
  value: number;
  last_sold_at: Date | null;
};

/**
 * Phone plan Phase 4 item 3: one Monday-to-Sunday week, pharmacy time. For each branch where the
 * caller is owner or manager and holds `reports.view`: sales after refunds and their number,
 * against the week before, and the margin where they may see costs (`costs.view`), counted as
 * the Profitability report counts it (sale lines at the batch's cost, less completed customer
 * returns by the return's own date). Across those branches, the week's five best products by
 * revenue after refunds; and, at the ones where they may see stock (`inventory.view`), the five
 * products holding the most on-hand value with no sale in the 4 weeks to the week's Sunday.
 * Read only.
 */
@Injectable()
export class OwnerWeeklyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
  ) {}

  async read(
    user: RequestUser,
    pickedBranchId: string | null,
    week?: string,
    now: Date = new Date(),
  ): Promise<OwnerWeekly> {
    assertOwnerOrManager(user);
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: user.tenantId },
      select: { timezone: true },
    });
    const tenantZone = safeTimeZone(tenant?.timezone);
    const currentWeek = mondayOf(businessDateKey(tenantZone, now));
    const earliestWeek = shiftDateKey(currentWeek, -7 * WEEKLY_MAX_WEEKS_BACK);
    const weekStart = week ?? shiftDateKey(currentWeek, -7);
    if (
      !isDateKey(weekStart) ||
      mondayOf(weekStart) !== weekStart ||
      weekStart > currentWeek ||
      weekStart < earliestWeek
    ) {
      throw new BadRequestException(
        `Pick a week that starts on a Monday, this week or up to ${WEEKLY_MAX_WEEKS_BACK} weeks back.`,
      );
    }
    const weekEnd = shiftDateKey(weekStart, 6);
    const nextWeek = shiftDateKey(weekStart, 7);
    const previousWeek = shiftDateKey(weekStart, -7);
    const slowFrom = shiftDateKey(weekEnd, -(SLOW_MOVER_DAYS - 1));

    const shown: { id: string; name: string; zone: string; mayCost: boolean }[] = [];
    const stockIds: string[] = [];
    for (const branch of await ownerBranches(this.prisma, user, pickedBranchId)) {
      const actor = await this.access.resolve(user, branch.id);
      if (!actor.has("reports.view")) continue;
      shown.push({
        id: branch.id,
        name: branch.name,
        zone: safeTimeZone(branch.timezone),
        mayCost: actor.has("costs.view"),
      });
      if (actor.has("inventory.view")) stockIds.push(branch.id);
    }
    const base = {
      asOf: now.toISOString(),
      weekStart,
      weekEnd,
      complete: weekStart < currentWeek,
      earliestWeek,
    };
    if (shown.length === 0) return { ...base, branches: [], topSellers: [], slowMovers: null };

    const weekWindows: BranchWindow[] = shown.map((branch) => ({
      id: branch.id,
      from: startOfBusinessDay(branch.zone, weekStart),
      to: startOfBusinessDay(branch.zone, nextWeek),
    }));

    const branches: OwnerWeeklyBranch[] = await Promise.all(
      shown.map(async (branch, index) => {
        const { from, to } = weekWindows[index];
        const [thisWeek, lastWeek, margin] = await Promise.all([
          this.sales(user.tenantId, branch.id, from, to),
          this.sales(user.tenantId, branch.id, startOfBusinessDay(branch.zone, previousWeek), from),
          branch.mayCost ? this.margin(user.tenantId, branch.id, from, to) : Promise.resolve(null),
        ]);
        return {
          branchId: branch.id,
          name: branch.name,
          sales: thisWeek.total,
          salesCount: thisWeek.count,
          previousSales: lastWeek.total,
          margin,
        };
      }),
    );

    const stockWindows: BranchWindow[] = shown
      .filter((branch) => stockIds.includes(branch.id))
      .map((branch) => ({
        id: branch.id,
        from: startOfBusinessDay(branch.zone, slowFrom),
        to: startOfBusinessDay(branch.zone, nextWeek),
      }));
    const [topSellers, slowMovers] = await Promise.all([
      this.topSellers(user.tenantId, weekWindows),
      stockWindows.length > 0
        ? this.slowMovers(user.tenantId, stockWindows, tenantZone)
        : Promise.resolve(null),
    ]);
    return { ...base, branches, topSellers, slowMovers };
  }

  /** Sales after refunds and their number, as Today and the daily summary count them. */
  private async sales(
    tenantId: string,
    branchId: string,
    from: Date,
    to: Date,
  ): Promise<{ total: number; count: number }> {
    const [row] = await this.prisma.$queryRaw<Array<{ total: number; count: number }>>`
      WITH sales AS (
        SELECT grand_total AS amount, 1 AS completed
        FROM sale
        WHERE tenant_id = ${tenantId}::uuid AND branch_id = ${branchId}::uuid
          AND status IN ('posted', 'partially_refunded', 'refunded')
          AND sold_at >= ${from} AND sold_at < ${to}
        UNION ALL
        SELECT -amount, 0
        FROM goods_return
        WHERE tenant_id = ${tenantId}::uuid AND branch_id = ${branchId}::uuid
          AND type = 'customer' AND status = 'completed'
          AND created_at >= ${from} AND created_at < ${to}
      )
      SELECT coalesce(sum(amount), 0)::float8 AS total, coalesce(sum(completed), 0)::int AS count
      FROM sales
    `;
    return { total: round2(row?.total ?? 0), count: row?.count ?? 0 };
  }

  /**
   * Revenue (sale lines' totals) and cost (the batch's cost price × units), less completed
   * customer returns by the return's own date, as the Profitability report nets them. Sales
   * later refunded in full stay in, so their return nets them out once, as `sales` does.
   */
  private async margin(tenantId: string, branchId: string, from: Date, to: Date): Promise<OwnerWeeklyMargin> {
    const [row] = await this.prisma.$queryRaw<Array<{ revenue: number; cost: number }>>`
      SELECT coalesce(sum(revenue), 0)::float8 AS revenue, coalesce(sum(cost), 0)::float8 AS cost
      FROM (
        SELECT si.line_total AS revenue, b.cost_price * si.qty AS cost
        FROM sale_item si
        JOIN sale s ON s.id = si.sale_id AND s.tenant_id = si.tenant_id
        JOIN batch b ON b.id = si.batch_id AND b.tenant_id = si.tenant_id
        WHERE si.tenant_id = ${tenantId}::uuid AND s.branch_id = ${branchId}::uuid
          AND s.status IN ('posted', 'partially_refunded', 'refunded')
          AND s.sold_at >= ${from} AND s.sold_at < ${to}
        UNION ALL
        SELECT -(gri.unit_price * gri.qty), -coalesce(b.cost_price * gri.qty, 0)
        FROM goods_return_item gri
        JOIN goods_return gr ON gr.id = gri.return_id AND gr.tenant_id = gri.tenant_id
        LEFT JOIN batch b ON b.id = gri.batch_id AND b.tenant_id = gri.tenant_id
        WHERE gri.tenant_id = ${tenantId}::uuid AND gr.branch_id = ${branchId}::uuid
          AND gr.type = 'customer' AND gr.status = 'completed'
          AND gr.created_at >= ${from} AND gr.created_at < ${to}
      ) lines
    `;
    const revenue = round2(row?.revenue ?? 0);
    const cost = round2(row?.cost ?? 0);
    const margin = round2(revenue - cost);
    return {
      revenue,
      cost,
      margin,
      percent: revenue === 0 ? null : Math.round((margin / revenue) * 1000) / 10,
    };
  }

  /** The week's best products by revenue after refunds, across the branches shown. */
  private async topSellers(tenantId: string, windows: BranchWindow[]): Promise<OwnerWeeklyTopSeller[]> {
    const saleIn = Prisma.join(
      windows.map(
        (w) => Prisma.sql`(s.branch_id = ${w.id}::uuid AND s.sold_at >= ${w.from} AND s.sold_at < ${w.to})`,
      ),
      " OR ",
    );
    const returnIn = Prisma.join(
      windows.map(
        (w) =>
          Prisma.sql`(gr.branch_id = ${w.id}::uuid AND gr.created_at >= ${w.from} AND gr.created_at < ${w.to})`,
      ),
      " OR ",
    );
    const rows = await this.prisma.$queryRaw<TopRow[]>`
      SELECT t.product_id, p.name, p.strength,
        sum(t.units)::int AS units,
        sum(t.revenue)::float8 AS revenue
      FROM (
        SELECT si.product_id, si.qty AS units, si.line_total AS revenue
        FROM sale_item si
        JOIN sale s ON s.id = si.sale_id AND s.tenant_id = si.tenant_id
        WHERE si.tenant_id = ${tenantId}::uuid
          AND s.status IN ('posted', 'partially_refunded', 'refunded')
          AND (${saleIn})
        UNION ALL
        SELECT gri.product_id, -gri.qty, -(gri.unit_price * gri.qty)
        FROM goods_return_item gri
        JOIN goods_return gr ON gr.id = gri.return_id AND gr.tenant_id = gri.tenant_id
        WHERE gri.tenant_id = ${tenantId}::uuid
          AND gr.type = 'customer' AND gr.status = 'completed'
          AND (${returnIn})
      ) t
      JOIN product p ON p.id = t.product_id AND p.tenant_id = ${tenantId}::uuid
      GROUP BY t.product_id, p.name, p.strength
      HAVING sum(t.revenue) > 0
      ORDER BY sum(t.revenue) DESC, p.name ASC
      LIMIT 5
    `;
    return rows.map((row) => ({
      productId: row.product_id,
      name: productName(row.name, row.strength),
      units: row.units,
      revenue: round2(row.revenue),
    }));
  }

  /**
   * Products on hand at these branches (`batch_stock`, sellable and quarantined) with no sale at
   * any of them in the window, most on-hand value at selling price first, with the day they
   * last sold there.
   */
  private async slowMovers(
    tenantId: string,
    windows: BranchWindow[],
    zone: string,
  ): Promise<OwnerWeeklySlowMover[]> {
    const ids = Prisma.join(windows.map((w) => Prisma.sql`${w.id}::uuid`));
    const recent = Prisma.join(
      windows.map(
        (w) => Prisma.sql`(s.branch_id = ${w.id}::uuid AND s.sold_at >= ${w.from} AND s.sold_at < ${w.to})`,
      ),
      " OR ",
    );
    const rows = await this.prisma.$queryRaw<SlowRow[]>`
      WITH stock AS (
        SELECT bs.product_id,
          sum(bs.on_hand_qty)::int AS on_hand,
          sum(bs.on_hand_qty * b.selling_price)::float8 AS value
        FROM batch_stock bs
        JOIN batch b ON b.id = bs.batch_id AND b.tenant_id = bs.tenant_id
        WHERE bs.tenant_id = ${tenantId}::uuid
          AND bs.branch_id IN (${ids})
          AND bs.on_hand_qty > 0
        GROUP BY bs.product_id
      ),
      sold AS (
        SELECT si.product_id, max(s.sold_at) AS last_sold_at, bool_or(${recent}) AS recent
        FROM sale_item si
        JOIN sale s ON s.id = si.sale_id AND s.tenant_id = si.tenant_id
        WHERE si.tenant_id = ${tenantId}::uuid
          AND s.branch_id IN (${ids})
          AND s.status IN ('posted', 'partially_refunded', 'refunded')
          AND si.product_id IN (SELECT product_id FROM stock)
        GROUP BY si.product_id
      )
      SELECT stock.product_id, p.name, p.strength, stock.on_hand, stock.value, sold.last_sold_at
      FROM stock
      JOIN product p ON p.id = stock.product_id AND p.tenant_id = ${tenantId}::uuid
      LEFT JOIN sold ON sold.product_id = stock.product_id
      WHERE coalesce(sold.recent, false) = false
      ORDER BY stock.value DESC, p.name ASC
      LIMIT 5
    `;
    return rows.map((row) => ({
      productId: row.product_id,
      name: productName(row.name, row.strength),
      onHand: row.on_hand,
      value: round2(row.value),
      lastSoldKey: row.last_sold_at ? businessDateKey(zone, new Date(row.last_sold_at)) : null,
    }));
  }
}
