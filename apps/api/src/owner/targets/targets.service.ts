import { Injectable } from "@nestjs/common";
import type { OwnerTargetBranch, OwnerTargets } from "@pharmaceylon/shared";
import {
  businessDateKey,
  safeTimeZone,
  startOfBusinessDay,
} from "../../common/business-date.util";
import { PrismaService } from "../../prisma/prisma.service";
import { AccessService } from "../../security/access.service";
import type { RequestUser } from "../../security/interfaces/authenticated-request.interface";
import { assertOwnerOrManager, ownerBranches } from "../owner-scope";

/** "2026-12" → "2027-01"; `by` months later (negative for earlier). */
export function shiftMonth(yearMonth: string, by: number): string {
  const [year, month] = yearMonth.split("-").map(Number);
  const index = year * 12 + (month - 1) + by;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

export function daysInMonth(yearMonth: string): number {
  const [year, month] = yearMonth.split("-").map(Number);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Phone plan Phase 3 item 5: each branch where the caller is owner or manager and holds
 * `sales.view`, against its month's target (Settings › Branches on the web): sales so far this
 * month after refunds, as Today counts them, what each remaining day needs, last month's result
 * and next month's target. Setting next month's target is the web's own route.
 */
@Injectable()
export class OwnerTargetsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
  ) {}

  async read(user: RequestUser, pickedBranchId: string | null, now: Date = new Date()): Promise<OwnerTargets> {
    assertOwnerOrManager(user);
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: user.tenantId },
      select: { timezone: true },
    });
    const todayKey = businessDateKey(safeTimeZone(tenant?.timezone), now);
    const thisMonth = todayKey.slice(0, 7);
    const months = [shiftMonth(thisMonth, -1), thisMonth, shiftMonth(thisMonth, 1)];

    const branches: OwnerTargetBranch[] = [];
    for (const branch of await ownerBranches(this.prisma, user, pickedBranchId)) {
      const actor = await this.access.resolve(user, branch.id);
      if (!actor.has("sales.view")) continue;
      const zone = safeTimeZone(branch.timezone);
      const [targets, lastSales, thisSales] = await Promise.all([
        this.prisma.branchMonthlyTarget.findMany({
          where: { tenantId: user.tenantId, branchId: branch.id, yearMonth: { in: months } },
          select: { yearMonth: true, targetAmount: true },
        }),
        this.sales(
          user.tenantId,
          branch.id,
          startOfBusinessDay(zone, `${months[0]}-01`),
          startOfBusinessDay(zone, `${thisMonth}-01`),
        ),
        this.sales(user.tenantId, branch.id, startOfBusinessDay(zone, `${thisMonth}-01`), now),
      ]);
      const target = (month: string) => {
        const row = targets.find((entry) => entry.yearMonth === month);
        return row ? Number(row.targetAmount) : null;
      };
      const daysLeft = daysInMonth(thisMonth) - Number(todayKey.slice(8, 10)) + 1;
      const thisTarget = target(thisMonth);
      branches.push({
        branchId: branch.id,
        name: branch.name,
        thisMonth: {
          yearMonth: thisMonth,
          target: thisTarget,
          sales: thisSales,
          daysLeft,
          perDayNeeded:
            thisTarget === null
              ? null
              : Math.round((Math.max(0, thisTarget - thisSales) / daysLeft) * 100) / 100,
        },
        lastMonth: { yearMonth: months[0], target: target(months[0]), sales: lastSales },
        nextMonth: { yearMonth: months[2], target: target(months[2]) },
        maySet: actor.has("analytics.manage_targets"),
      });
    }
    return { asOf: now.toISOString(), todayKey, branches };
  }

  private async sales(tenantId: string, branchId: string, from: Date, to: Date): Promise<number> {
    const [row] = await this.prisma.$queryRaw<Array<{ total: number }>>`
      SELECT coalesce(sum(amount), 0)::float8 AS total FROM (
        SELECT grand_total AS amount FROM sale
        WHERE tenant_id = ${tenantId}::uuid AND branch_id = ${branchId}::uuid
          AND status IN ('posted', 'partially_refunded', 'refunded')
          AND sold_at >= ${from} AND sold_at < ${to}
        UNION ALL
        SELECT -amount FROM goods_return
        WHERE tenant_id = ${tenantId}::uuid AND branch_id = ${branchId}::uuid
          AND type = 'customer' AND status = 'completed'
          AND created_at >= ${from} AND created_at < ${to}
      ) month
    `;
    return Math.round((row?.total ?? 0) * 100) / 100;
  }
}
