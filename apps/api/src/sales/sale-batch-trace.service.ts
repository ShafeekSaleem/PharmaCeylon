import { Injectable } from "@nestjs/common";
import { GoodsReturnStatus, GoodsReturnType, SaleStatus } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { SaleReadService } from "./sale-read.service";

/** Sale lines read for one trace at most; a batch is a few hundred packs, not tens of thousands. */
const TRACE_LINE_CAP = 20000;

export type BatchTrace = {
  batchNo: string;
  product: { id: string; name: string; genericName: string | null };
  /** The earliest expiry among the batch's rows (they normally agree). */
  expiryDate: string;
  /** Units are on hand and every one of them is held in quarantine (from `batch_stock`). */
  quarantined: boolean;
  sales: number;
  branches: number;
  /** Units still with customers: sold less those brought back on a completed customer return. */
  units: number;
  /** Units brought back on completed customer returns of these sales. */
  returnedUnits: number;
  namedCustomers: number;
  walkIn: number;
  firstSoldAt: string | null;
  lastSoldAt: string | null;
};

/**
 * SH1 #530 PR 9: where one batch went. Typing a batch number into the Sales search shows this
 * above the list: how many sales took it, at how many branches, how many units and how many of
 * the buyers are named customers — the first questions of a recall. It reads every branch the
 * caller may view sales at, whatever the list's own branch pick, because a batch moves between
 * branches by transfer. Voided sales are left out; nothing left the shop on them.
 */
@Injectable()
export class SaleBatchTraceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reads: SaleReadService,
  ) {}

  async trace(
    user: RequestUser,
    batchNo: string,
  ): Promise<{ batches: BatchTrace[]; truncated: boolean }> {
    const text = batchNo.trim();
    if (text.length < 2) return { batches: [], truncated: false };
    const branchIds = (await this.reads.viewableBranches(user)).map(
      (branch) => branch.id,
    );
    if (!branchIds.length) return { batches: [], truncated: false };

    const batches = await this.prisma.batch.findMany({
      where: {
        tenantId: user.tenantId,
        branchId: { in: branchIds },
        batchNo: { equals: text, mode: "insensitive" },
      },
      select: {
        id: true,
        batchNo: true,
        expiryDate: true,
        stock: { select: { onHandQty: true, quarantinedQty: true } },
        product: { select: { id: true, name: true, genericName: true } },
      },
    });
    if (!batches.length) return { batches: [], truncated: false };

    const lines = await this.prisma.saleItem.findMany({
      where: {
        tenantId: user.tenantId,
        batchId: { in: batches.map((batch) => batch.id) },
        sale: {
          tenantId: user.tenantId,
          branchId: { in: branchIds },
          status: { not: SaleStatus.voided },
        },
      },
      select: {
        qty: true,
        batchId: true,
        sale: {
          select: { id: true, branchId: true, customerId: true, soldAt: true },
        },
      },
      take: TRACE_LINE_CAP + 1,
    });
    const truncated = lines.length > TRACE_LINE_CAP;
    const returned = await this.prisma.goodsReturnItem.groupBy({
      by: ["batchId"],
      where: {
        tenantId: user.tenantId,
        batchId: { in: batches.map((batch) => batch.id) },
        goodsReturn: {
          tenantId: user.tenantId,
          type: GoodsReturnType.customer,
          status: GoodsReturnStatus.completed,
          sale: {
            branchId: { in: branchIds },
            status: { not: SaleStatus.voided },
          },
        },
      },
      _sum: { qty: true },
    });

    // One trace per product: the same batch number on two products is two different batches.
    const groupOf = new Map(
      batches.map((batch) => [batch.id, batch.product.id]),
    );
    type Group = {
      rows: typeof batches;
      sales: Map<string, { branchId: string; customerId: string | null }>;
      units: number;
      returned: number;
      first: Date | null;
      last: Date | null;
    };
    const groups = new Map<string, Group>();
    for (const batch of batches) {
      const group: Group = groups.get(batch.product.id) ?? {
        rows: [],
        sales: new Map(),
        units: 0,
        returned: 0,
        first: null,
        last: null,
      };
      group.rows.push(batch);
      groups.set(batch.product.id, group);
    }
    for (const line of lines.slice(0, TRACE_LINE_CAP)) {
      const group = groups.get(groupOf.get(line.batchId) ?? "");
      if (!group) continue;
      group.units += line.qty;
      group.sales.set(line.sale.id, {
        branchId: line.sale.branchId,
        customerId: line.sale.customerId,
      });
      if (!group.first || line.sale.soldAt < group.first)
        group.first = line.sale.soldAt;
      if (!group.last || line.sale.soldAt > group.last)
        group.last = line.sale.soldAt;
    }

    for (const row of returned) {
      const group = groups.get(groupOf.get(row.batchId ?? "") ?? "");
      if (group) group.returned += row._sum.qty ?? 0;
    }

    const traces: BatchTrace[] = [...groups.values()].map((group) => {
      const sales = [...group.sales.values()];
      const named = new Set(
        sales.map((sale) => sale.customerId).filter(Boolean),
      );
      const head = group.rows[0]!;
      const expiry = group.rows.reduce(
        (min, row) => (row.expiryDate < min ? row.expiryDate : min),
        head.expiryDate,
      );
      return {
        batchNo: head.batchNo,
        product: head.product,
        expiryDate: expiry.toISOString().slice(0, 10),
        quarantined: heldInFull(group.rows),
        sales: sales.length,
        branches: new Set(sales.map((sale) => sale.branchId)).size,
        units: Math.max(group.units - group.returned, 0),
        returnedUnits: group.returned,
        namedCustomers: named.size,
        walkIn: sales.filter((sale) => !sale.customerId).length,
        firstSoldAt: group.first?.toISOString() ?? null,
        lastSoldAt: group.last?.toISOString() ?? null,
      };
    });
    traces.sort(
      (a, b) =>
        b.sales - a.sales || a.product.name.localeCompare(b.product.name),
    );
    return { batches: traces, truncated };
  }
}

/**
 * Held when there is stock and all of it sits in quarantine, summed over every branch's row.
 * `Batch.isQuarantined` alone misses a part-held batch and calls a sold-out one held.
 */
function heldInFull(
  rows: Array<{ stock: { onHandQty: number; quarantinedQty: number } | null }>,
): boolean {
  let onHand = 0;
  let held = 0;
  for (const row of rows) {
    onHand += row.stock?.onHandQty ?? 0;
    held += row.stock?.quarantinedQty ?? 0;
  }
  return onHand > 0 && held >= onHand;
}
