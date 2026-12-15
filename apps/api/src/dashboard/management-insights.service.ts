import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import type {
  ManagementWidget,
  ManagementInsights,
} from "@pharmaceylon/shared";
import { PrismaService } from "../prisma/prisma.service";
import { AccessService } from "../security/access.service";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { AnalyticsService } from "../analytics/analytics.service";
import { ReportsService } from "../reports/reports.service";
import { ReportSyncFreshnessService } from "../reports/report-sync-freshness.service";
import {
  businessToday,
  safeTimeZone,
  addDays,
} from "../common/business-date.util";
import {
  assertDailyWorkBranchesScopeEligible,
  branchIncludedInOverview,
  distinctOverviewBranchIds,
} from "./daily-work-branches-scope";
import {
  matchTransfers,
  profitSummary,
  paymentSummary,
  type Position,
} from "./management-rules";

async function bounded<T, U>(items: T[], fn: (input: T) => Promise<U>) {
  const result: U[] = [];
  for (let i = 0; i < items.length; i += 4)
    result.push(...(await Promise.all(items.slice(i, i + 4).map(fn))));
  return result;
}
type Branch = {
  id: string;
  name: string;
  timezone: string;
  desktopPosRollout: string;
};
@Injectable()
export class ManagementInsightsService {
  constructor(
    private db: PrismaService,
    private access: AccessService,
    private reports: ReportsService,
    private analytics: AnalyticsService,
    private freshness: ReportSyncFreshnessService,
  ) {}
  async read(
    user: RequestUser,
    branchId: string,
    scope: string,
    widget: string,
  ) {
    if (
      !["branch", "branches"].includes(scope) ||
      !["profit", "payments", "supplierDue", "redistribution"].includes(widget)
    )
      throw new BadRequestException("Unknown dashboard scope or widget");
    const all = scope === "branches";
    if (all) assertDailyWorkBranchesScopeEligible(user);
    else if (!branchIncludedInOverview(user, branchId))
      throw new ForbiddenException();
    const { tenantId } = user;
    const ids =
      all || widget === "redistribution"
        ? distinctOverviewBranchIds(user)
        : [branchId];
    const company = widget === "supplierDue";
    const branches = await this.db.branch.findMany({
      where: {
        tenantId,
        isActive: true,
        ...(company ? {} : { id: { in: ids } }),
      },
      select: { id: true, name: true, timezone: true, desktopPosRollout: true },
    });
    if (!branches.length || (!all && !branches.some((b) => b.id === branchId)))
      throw new ForbiddenException();
    if (
      company &&
      !branches.every((b) =>
        user.branchRoles.some((r) => r.branchId === b.id && r.role === "owner"),
      )
    )
      throw new ForbiddenException();
    const required =
      widget === "redistribution"
        ? [
            "inventory.view",
            "inventory.view_other_branches_availability",
            "transfers.manage",
          ]
        : company
          ? ["reports.view", "analytics.view", "suppliers.view"]
          : ["reports.view"];
    const permitted = await bounded(branches, async (b) => {
      const actor = await this.access.resolve(user, b.id);
      return required.every((k) => actor.has(k));
    });
    if (permitted.some((ok) => !ok))
      throw new ForbiddenException("Missing permission in dashboard scope");
    const asOf = new Date();
    const envelope = { asOf: asOf.toISOString(), branches: branches.length };
    let data: ManagementInsights[ManagementWidget];
    switch (widget) {
      case "profit":
        data = profitSummary(
          (
            await bounded(branches, (b) =>
              this.reports.marginByProduct(tenantId, b.id, 30),
            )
          ).flat(),
        );
        break;
      case "payments":
        data = paymentSummary(
          await bounded(branches, (b) =>
            this.reports.salesByPaymentMethod(tenantId, b.id, 1),
          ),
        );
        break;
      case "supplierDue": {
        const s = await this.analytics.financialSnapshot(tenantId);
        data = {
          outstanding: s.payablesOutstanding,
          suppliers: s.payablesSupplierCount,
          ...s.payablesDue,
        };
        break;
      }
      default:
        data = await this.transfers(
          tenantId,
          branches,
          asOf,
          all ? undefined : branchId,
        );
    }
    return { ...envelope, data };
  }
  private async transfers(
    tenantId: string,
    branches: Branch[],
    now: Date,
    receiverId?: string,
  ) {
    const checked = await bounded(branches, async (b) => {
      const [fresh, enrollments] = await Promise.all([
        this.freshness.freshness(tenantId, b.id, 90),
        this.db.terminalEnrollment.findMany({
          where: { tenantId, branchId: b.id, revokedAt: null },
          select: {
            checkIn: { select: { health: true, healthReportedAt: true } },
          },
        }),
      ]);
      if (
        !fresh.complete ||
        (!enrollments.length && b.desktopPosRollout === "live")
      )
        return false;
      return enrollments.every(({ checkIn }) => {
        const health = checkIn?.health as {
          unsyncedSales?: { count?: number };
        } | null;
        return (
          !!checkIn?.healthReportedAt &&
          now.getTime() - checkIn.healthReportedAt.getTime() <= 5 * 60_000 &&
          health?.unsyncedSales?.count === 0
        );
      });
    });
    const usable = branches.filter((_, i) => checked[i]);
    const excluded = branches.length - usable.length;
    if (
      usable.length < 2 ||
      (receiverId && !usable.some((b) => b.id === receiverId))
    )
      return { excluded, suggestions: [] };
    const branchId = { in: usable.map((b) => b.id) };
    const [lots, orders, requests, moves, sales] = await Promise.all([
      this.db.batchStock.findMany({
        where: {
          tenantId,
          branchId,
          batch: {
            tenantId,
            product: {
              tenantId,
              isActive: true,
              isControlled: false,
              reorderLevel: { gt: 0 },
            },
          },
        },
        select: {
          branchId: true,
          productId: true,
          onHandQty: true,
          reservedQty: true,
          quarantinedQty: true,
          batch: {
            select: {
              expiryDate: true,
              needsExpiryReview: true,
              isQuarantined: true,
              product: {
                select: {
                  name: true,
                  id: true,
                  reorderLevel: true,
                  unitsPerPack: true,
                },
              },
            },
          },
        },
      }),
      this.db.purchaseOrderItem.findMany({
        where: {
          tenantId,
          purchaseOrder: {
            tenantId,
            branchId,
            status: {
              in: ["pending_approval", "issued", "partially_received"],
            },
          },
        },
        select: {
          productId: true,
          orderedQty: true,
          receivedQty: true,
          purchaseOrder: { select: { branchId: true } },
        },
      }),
      this.db.stockRequest.findMany({
        where: {
          tenantId,
          status: "open",
          OR: [{ fromBranchId: branchId }, { toBranchId: branchId }],
        },
        select: { productId: true, fromBranchId: true, toBranchId: true },
      }),
      this.db.transferItem.findMany({
        where: {
          tenantId,
          transfer: {
            tenantId,
            status: {
              in: ["requested", "approved", "in_transit", "partially_received"],
            },
            OR: [{ fromBranchId: branchId }, { toBranchId: branchId }],
          },
        },
        select: {
          productId: true,
          transfer: { select: { fromBranchId: true, toBranchId: true } },
        },
      }),
      this.db.$queryRaw<{ key: string; units: number }[]>`
 SELECT s.branch_id::text || ':' || i.product_id::text AS key, SUM(i.qty)::int AS units
 FROM sale_item i JOIN sale s ON i.sale_id=s.id AND i.tenant_id=s.tenant_id
 WHERE s.tenant_id=${tenantId}::uuid AND s.branch_id=ANY(${branchId.in}::uuid[])
 AND s.status IN ('posted','partially_refunded')
 AND s.sold_at BETWEEN ${new Date(now.getTime() - 14 * 86400000)} AND ${now}
 GROUP BY s.branch_id,i.product_id`,
    ]);
    const sold = new Map(sales.map((s) => [s.key, s.units]));
    const incoming = new Set(
      orders
        .filter((o) => o.orderedQty > o.receivedQty)
        .map((o) => o.purchaseOrder.branchId + ":" + o.productId),
    );
    const committed = new Set<string>();
    for (const move of [
      ...requests,
      ...moves.map((m) => ({ ...m.transfer, productId: m.productId })),
    ]) {
      incoming.add(move.toBranchId + ":" + move.productId);
      committed.add(move.fromBranchId + ":" + move.productId);
    }
    const dates = new Map(
      usable.map((b) => [b.id, businessToday(safeTimeZone(b.timezone), now)]),
    );
    const positions = new Map<string, Position>();
    for (const lot of lots) {
      const b = usable.find((b) => b.id === lot.branchId)!;
      const k = b.id + ":" + lot.productId;
      const p = positions.get(k) ?? {
        branch: { id: b.id, name: b.name },
        product: lot.batch.product,
        available: 0,
        eligible: 0,
        sold14: sold.get(k) ?? 0,
        incoming: incoming.has(k),
        committed: committed.has(k),
      };
      const day = dates.get(b.id)!;
      const units = Math.max(
        0,
        lot.onHandQty - lot.quarantinedQty - lot.reservedQty,
      );
      if (
        !lot.batch.needsExpiryReview &&
        !lot.batch.isQuarantined &&
        lot.batch.expiryDate >= day
      ) {
        p.available += units;
        if (lot.batch.expiryDate > addDays(day, 30)) p.eligible += units;
      }
      positions.set(k, p);
    }
    return {
      excluded,
      suggestions: matchTransfers([...positions.values()], receiverId).slice(
        0,
        10,
      ),
    };
  }
}
