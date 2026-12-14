import {
  STOCK_REQUEST_MAX_QTY,
  type ManagementInsights,
  type TransferOpportunity,
} from "@pharmaceylon/shared";
import { Prisma } from "@prisma/client";

export function profitSummary(
  lines: { revenue: string; cost: string }[],
): ManagementInsights["profit"] {
  let revenue = new Prisma.Decimal(0),
    cost = new Prisma.Decimal(0);
  for (const line of lines) {
    revenue = revenue.add(line.revenue);
    cost = cost.add(line.cost);
  }
  const gross = revenue.sub(cost);
  return {
    revenue: revenue.toNumber(),
    cost: cost.toNumber(),
    grossProfit: gross.toNumber(),
    margin: revenue.gt(0) ? gross.mul(100).div(revenue).toNumber() : null,
  };
}
export function paymentSummary(
  reports: {
    methods: { method: string; revenue: string }[];
    freshness: { pendingOfflineCount: number };
  }[],
): ManagementInsights["payments"] {
  const sums = new Map<string, Prisma.Decimal>();
  let pending = 0;
  for (const report of reports) {
    pending += report.freshness.pendingOfflineCount;
    for (const m of report.methods)
      sums.set(
        m.method,
        (sums.get(m.method) ?? new Prisma.Decimal(0)).add(m.revenue),
      );
  }
  return {
    pending,
    methods: [...sums]
      .map(([method, value]) => ({ method, amount: value.toNumber() }))
      .sort((a, b) => b.amount - a.amount || a.method.localeCompare(b.method)),
  };
}
type Branch = { id: string; name: string };
export type Position = {
  branch: Branch;
  product: {
    id: string;
    name: string;
    reorderLevel: number;
    unitsPerPack: number;
  };
  available: number;
  eligible: number;
  sold14: number;
  incoming: boolean;
  committed: boolean;
};
/** Allocate each donor's spare units once per snapshot. Never reserve or move stock here. */
export function matchTransfers(
  positions: Position[],
  receiverId?: string,
): TransferOpportunity[] {
  const byProduct = new Map<string, Position[]>();
  for (const p of positions) {
    const list = byProduct.get(p.product.id) ?? [];
    list.push(p);
    byProduct.set(p.product.id, list);
  }
  const results: TransferOpportunity[] = [];
  for (const group of byProduct.values()) {
    const { id, name, reorderLevel, unitsPerPack: pack } = group[0].product;
    if (reorderLevel <= 0 || pack < 1) continue;
    const donors = group
      .filter((p) => !p.committed)
      .map((p) => {
        const keep = Math.max(reorderLevel, p.sold14);
        return { branch: p.branch, keep, left: p.eligible - keep };
      });
    const receivers = group
      .filter(
        (p) =>
          !p.incoming &&
          p.available < reorderLevel &&
          (!receiverId || receiverId === p.branch.id),
      )
      .sort(
        (a, b) =>
          a.available - b.available || a.branch.id.localeCompare(b.branch.id),
      );
    for (const r of receivers) {
      const donor = donors.sort(
        (a, b) => b.left - a.left || a.branch.id.localeCompare(b.branch.id),
      )[0];
      if (!donor || donor.left < pack) break;
      const shortage = reorderLevel - r.available;
      const quantity =
        Math.floor(
          Math.min(shortage, donor.left, STOCK_REQUEST_MAX_QTY) / pack,
        ) * pack;
      if (quantity <= 0) continue;
      results.push({
        id: [id, donor.branch.id, r.branch.id].join(":"),
        name,
        productId: id,
        donor: donor.branch,
        receiver: r.branch,
        quantity,
        shortage,
        surplus: donor.left,
        protectedUnits: donor.keep,
        available: r.available,
        pack,
      });
      donor.left -= quantity;
    }
  }
  return results.sort(
    (a, b) =>
      Number(a.available > 0) - Number(b.available > 0) ||
      b.quantity - a.quantity ||
      a.id.localeCompare(b.id),
  );
}
