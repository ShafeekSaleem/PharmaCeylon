import { PrismaService } from "../prisma/prisma.service";

export type RequesterLookup = Map<string, { id: string; name: string } | null>;

function parseSourceId(itemId: string): { table: string; id: string } | null {
  const idx = itemId.indexOf(":");
  if (idx <= 0) return null;
  return { table: itemId.slice(0, idx), id: itemId.slice(idx + 1) };
}

/** Batch-resolve requester (source-document creator) for daily-work ids. */
export async function loadDailyWorkRequesters(
  prisma: PrismaService,
  tenantId: string,
  itemIds: readonly string[],
): Promise<RequesterLookup> {
  const out: RequesterLookup = new Map();
  const byPrefix = new Map<string, string[]>();
  for (const itemId of itemIds) {
    const parsed = parseSourceId(itemId);
    if (!parsed) {
      out.set(itemId, null);
      continue;
    }
    const list = byPrefix.get(parsed.table) ?? [];
    list.push(parsed.id);
    byPrefix.set(parsed.table, list);
    out.set(itemId, null);
  }

  async function attach(
    prefix: string,
    rows: Array<{ sourceId: string; id: string; name: string }>,
  ) {
    const reverse = new Map(rows.map((row) => [row.sourceId, { id: row.id, name: row.name }]));
    for (const itemId of itemIds) {
      if (!itemId.startsWith(`${prefix}:`)) continue;
      const sourceId = itemId.slice(prefix.length + 1);
      out.set(itemId, reverse.get(sourceId) ?? null);
    }
  }

  const tenant = tenantId;

  if (byPrefix.has("po")) {
    const ids = byPrefix.get("po")!;
    const rows = await prisma.purchaseOrder.findMany({
      where: { tenantId: tenant, id: { in: ids } },
      select: { id: true, creator: { select: { id: true, fullName: true } } },
    });
    await attach(
      "po",
      rows.map((row) => ({
        sourceId: row.id,
        id: row.creator.id,
        name: row.creator.fullName,
      })),
    );
  }

  if (byPrefix.has("delivery")) {
    const ids = byPrefix.get("delivery")!;
    const rows = await prisma.heldDelivery.findMany({
      where: { tenantId: tenant, id: { in: ids } },
      select: { id: true, requester: { select: { id: true, fullName: true } } },
    });
    await attach(
      "delivery",
      rows.map((row) => ({
        sourceId: row.id,
        id: row.requester.id,
        name: row.requester.fullName,
      })),
    );
  }

  if (byPrefix.has("prepared")) {
    const ids = byPrefix.get("prepared")!;
    const rows = await prisma.preparedReceipt.findMany({
      where: { tenantId: tenant, id: { in: ids } },
      select: { id: true, preparer: { select: { id: true, fullName: true } } },
    });
    await attach(
      "prepared",
      rows.map((row) => ({
        sourceId: row.id,
        id: row.preparer.id,
        name: row.preparer.fullName,
      })),
    );
  }

  if (byPrefix.has("adjustment")) {
    const ids = byPrefix.get("adjustment")!;
    const rows = await prisma.heldAdjustment.findMany({
      where: { tenantId: tenant, id: { in: ids } },
      select: { id: true, requester: { select: { id: true, fullName: true } } },
    });
    await attach(
      "adjustment",
      rows.map((row) => ({
        sourceId: row.id,
        id: row.requester.id,
        name: row.requester.fullName,
      })),
    );
  }

  if (byPrefix.has("transfer")) {
    const ids = byPrefix.get("transfer")!;
    const rows = await prisma.transfer.findMany({
      where: { tenantId: tenant, id: { in: ids } },
      select: { id: true, requester: { select: { id: true, fullName: true } } },
    });
    await attach(
      "transfer",
      rows.map((row) => ({
        sourceId: row.id,
        id: row.requester.id,
        name: row.requester.fullName,
      })),
    );
  }

  if (byPrefix.has("stocktake")) {
    const ids = byPrefix.get("stocktake")!;
    const rows = await prisma.stocktake.findMany({
      where: { tenantId: tenant, id: { in: ids } },
      select: { id: true, counter: { select: { id: true, fullName: true } } },
    });
    await attach(
      "stocktake",
      rows.map((row) => ({
        sourceId: row.id,
        id: row.counter.id,
        name: row.counter.fullName,
      })),
    );
  }

  if (byPrefix.has("return")) {
    const ids = byPrefix.get("return")!;
    const rows = await prisma.goodsReturn.findMany({
      where: { tenantId: tenant, id: { in: ids } },
      select: { id: true, requester: { select: { id: true, fullName: true } } },
    });
    await attach(
      "return",
      rows.map((row) => ({
        sourceId: row.id,
        id: row.requester.id,
        name: row.requester.fullName,
      })),
    );
  }

  if (byPrefix.has("refund")) {
    const ids = byPrefix.get("refund")!;
    const rows = await prisma.saleRefundRequest.findMany({
      where: { tenantId: tenant, id: { in: ids } },
      select: { id: true, requestedBy: true },
    });
    const userIds = [...new Set(rows.map((row) => row.requestedBy))];
    const users = await prisma.appUser.findMany({
      where: { tenantId: tenant, id: { in: userIds } },
      select: { id: true, fullName: true },
    });
    const userMap = new Map(users.map((user) => [user.id, user.fullName]));
    await attach(
      "refund",
      rows
        .map((row) => {
          const name = userMap.get(row.requestedBy);
          return name
            ? { sourceId: row.id, id: row.requestedBy, name }
            : null;
        })
        .filter((row): row is { sourceId: string; id: string; name: string } => row !== null),
    );
  }

  if (byPrefix.has("payout")) {
    const ids = byPrefix.get("payout")!;
    const rows = await prisma.supplierCashPayout.findMany({
      where: { tenantId: tenant, id: { in: ids } },
      select: { id: true, requestedBy: true },
    });
    const userIds = [...new Set(rows.map((row) => row.requestedBy))];
    const users = await prisma.appUser.findMany({
      where: { tenantId: tenant, id: { in: userIds } },
      select: { id: true, fullName: true },
    });
    const userMap = new Map(users.map((user) => [user.id, user.fullName]));
    await attach(
      "payout",
      rows
        .map((row) => {
          const name = userMap.get(row.requestedBy);
          return name ? { sourceId: row.id, id: row.requestedBy, name } : null;
        })
        .filter((row): row is { sourceId: string; id: string; name: string } => row !== null),
    );
  }

  if (byPrefix.has("hold")) {
    const ids = byPrefix.get("hold")!;
    const rows = await prisma.heldSale.findMany({
      where: { tenantId: tenant, id: { in: ids } },
      select: { id: true, holder: { select: { id: true, fullName: true } } },
    });
    await attach(
      "hold",
      rows.map((row) => ({
        sourceId: row.id,
        id: row.holder.id,
        name: row.holder.fullName,
      })),
    );
  }

  if (byPrefix.has("mismatch")) {
    const ids = byPrefix.get("mismatch")!;
    const rows = await prisma.counterMismatchReport.findMany({
      where: { tenantId: tenant, id: { in: ids } },
      select: { id: true, reportedBy: true },
    });
    const userIds = [...new Set(rows.map((row) => row.reportedBy))];
    const users = await prisma.appUser.findMany({
      where: { tenantId: tenant, id: { in: userIds } },
      select: { id: true, fullName: true },
    });
    const userMap = new Map(users.map((user) => [user.id, user.fullName]));
    await attach(
      "mismatch",
      rows
        .map((row) => {
          const name = userMap.get(row.reportedBy);
          return name
            ? { sourceId: row.id, id: row.reportedBy, name }
            : null;
        })
        .filter((row): row is { sourceId: string; id: string; name: string } => row !== null),
    );
  }

  if (byPrefix.has("stock_case")) {
    const ids = byPrefix.get("stock_case")!;
    const rows = await prisma.offlineStockResolution.findMany({
      where: { tenantId: tenant, caseId: { in: ids }, status: { in: ["prepared", "approved"] } },
      orderBy: { requestedAt: "desc" },
      select: { caseId: true, requestedBy: true },
    });
    const latestByCase = new Map<string, string>();
    for (const row of rows) {
      if (!latestByCase.has(row.caseId)) latestByCase.set(row.caseId, row.requestedBy);
    }
    const userIds = [...new Set(latestByCase.values())];
    const users = await prisma.appUser.findMany({
      where: { tenantId: tenant, id: { in: userIds } },
      select: { id: true, fullName: true },
    });
    const userMap = new Map(users.map((user) => [user.id, user.fullName]));
    await attach(
      "stock_case",
      [...latestByCase.entries()]
        .map(([caseId, userId]) => {
          const name = userMap.get(userId);
          return name ? { sourceId: caseId, id: userId, name } : null;
        })
        .filter((row): row is { sourceId: string; id: string; name: string } => row !== null),
    );
  }

  return out;
}