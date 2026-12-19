import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { OwnerExpiryBranch, OwnerExpiryFigure, OwnerExpiryRisk } from "@pharmaceylon/shared";
import { addDays, businessDateKey, dateKeyToUtc, safeTimeZone } from "../../common/business-date.util";
import { PrismaService } from "../../prisma/prisma.service";
import { AccessService } from "../../security/access.service";
import type { RequestUser } from "../../security/interfaces/authenticated-request.interface";
import { assertOwnerOrManager, ownerBranches } from "../owner-scope";

type Row = {
  branch_id: string;
  bucket: number;
  batches: number;
  units: number;
  retail: number;
  cost: number;
};

const EMPTY: OwnerExpiryFigure = { batches: 0, units: 0, retail: 0, cost: 0 };

/**
 * Phone plan Phase 3 item 5: money at risk from expiry. For each branch where the caller is
 * owner or manager and holds `inventory.view`: stock on hand (sellable and quarantined, as
 * `batch_stock` counts it) whose batch expires within 30, 31 to 60 and 61 to 90 days of today,
 * pharmacy time, and what is already past its date. Valued at the batch's selling price, and at
 * cost only with `costs.view`. Batches waiting for a real expiry date are left out, as the
 * expiry plan leaves them out.
 */
@Injectable()
export class OwnerExpiryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
  ) {}

  async read(user: RequestUser, pickedBranchId: string | null, now: Date = new Date()): Promise<OwnerExpiryRisk> {
    assertOwnerOrManager(user);
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: user.tenantId },
      select: { timezone: true },
    });
    const todayKey = businessDateKey(safeTimeZone(tenant?.timezone), now);
    const today = dateKeyToUtc(todayKey);
    const branches = [];
    const mayCost = new Map<string, boolean>();
    for (const branch of await ownerBranches(this.prisma, user, pickedBranchId)) {
      const actor = await this.access.resolve(user, branch.id);
      if (!actor.has("inventory.view")) continue;
      branches.push(branch);
      mayCost.set(branch.id, actor.has("costs.view"));
    }
    if (branches.length === 0) return { asOf: now.toISOString(), todayKey, branches: [] };

    const ids = branches.map((branch) => branch.id);
    const rows = await this.prisma.$queryRaw<Row[]>`
      SELECT bs.branch_id,
        CASE
          WHEN b.expiry_date < ${today} THEN 0
          WHEN b.expiry_date <= ${addDays(today, 30)} THEN 30
          WHEN b.expiry_date <= ${addDays(today, 60)} THEN 60
          ELSE 90
        END AS bucket,
        count(*)::int AS batches,
        sum(bs.on_hand_qty)::int AS units,
        sum(bs.on_hand_qty * b.selling_price)::float8 AS retail,
        sum(bs.on_hand_qty * b.cost_price)::float8 AS cost
      FROM batch_stock bs
      JOIN batch b ON b.id = bs.batch_id AND b.tenant_id = bs.tenant_id
      WHERE bs.tenant_id = ${user.tenantId}::uuid
        AND bs.branch_id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})
        AND bs.on_hand_qty > 0
        AND b.needs_expiry_review = false
        AND b.expiry_date <= ${addDays(today, 90)}
      GROUP BY bs.branch_id, bucket
    `;

    const round = (value: number) => Math.round(value * 100) / 100;
    const figure = (branchId: string, bucket: number): OwnerExpiryFigure => {
      const row = rows.find((entry) => entry.branch_id === branchId && Number(entry.bucket) === bucket);
      if (!row) return { ...EMPTY, cost: mayCost.get(branchId) ? 0 : null };
      return {
        batches: row.batches,
        units: row.units,
        retail: round(row.retail),
        cost: mayCost.get(branchId) ? round(row.cost) : null,
      };
    };
    const result: OwnerExpiryBranch[] = branches.map((branch) => ({
      branchId: branch.id,
      name: branch.name,
      buckets: ([30, 60, 90] as const).map((withinDays) => ({
        withinDays,
        ...figure(branch.id, withinDays),
      })),
      expired: figure(branch.id, 0),
    }));
    return { asOf: now.toISOString(), todayKey, branches: result };
  }
}
