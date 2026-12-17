import type { DailyWorkItem } from "@pharmaceylon/shared";
import { formatAmount, poPurposeFact, WEB_CURRENCY } from "@pharmaceylon/shared";
import { linesValue } from "../common/approval-threshold.util";
import type { PrismaService } from "../prisma/prisma.service";

type FactsPrisma = Pick<PrismaService, "purchaseOrder" | "transfer">;

const PO_PREFIX = "po:";
const TRANSFER_PREFIX = "transfer:";

function idsWith(items: readonly Pick<DailyWorkItem, "id">[], prefix: string): string[] {
  return items
    .filter((item) => item.id.startsWith(prefix))
    .map((item) => item.id.slice(prefix.length));
}

function countText(count: number, one: string): string {
  return `${count} ${count === 1 ? one : `${one}s`}`;
}

/**
 * Phone Work list (17 Dec 2026): the short facts shown under a task's title, read in one query per
 * document type for the rows on the page. Purchase orders give the supplier, what the order is for
 * (when it says), the number of lines and, only with `costs.view`, the order total; transfers give the route and the number of lines.
 * Other kinds have no entry, and clients split `detail` instead.
 */
export async function loadDailyWorkFacts(
  prisma: FactsPrisma,
  tenantId: string,
  items: readonly Pick<DailyWorkItem, "id" | "detail">[],
  canSeeCosts: boolean,
): Promise<Map<string, string[]>> {
  const facts = new Map<string, string[]>();
  const poIds = idsWith(items, PO_PREFIX);
  const transferIds = idsWith(items, TRANSFER_PREFIX);
  const [orders, transfers] = await Promise.all([
    poIds.length === 0
      ? Promise.resolve([])
      : prisma.purchaseOrder.findMany({
          where: { tenantId, id: { in: poIds } },
          select: {
            id: true,
            shippingCharges: true,
            purpose: true,
            purposeNote: true,
            supplier: { select: { name: true } },
            items: {
              select: {
                orderedQty: true,
                unitCost: true,
                discountPercent: true,
                taxPercent: true,
              },
            },
          },
        }),
    transferIds.length === 0
      ? Promise.resolve([])
      : prisma.transfer.findMany({
          where: { tenantId, id: { in: transferIds } },
          select: { id: true, items: { select: { qty: true } } },
        }),
  ]);
  for (const order of orders) {
    const size = countText(order.items.length, "item");
    let total: string | null = null;
    if (canSeeCosts && order.items.length > 0) {
      const value = linesValue(
        order.items.map((line) => ({
          qty: line.orderedQty,
          unitAmount: line.unitCost,
          discountPercent: Number(line.discountPercent),
          taxPercent: Number(line.taxPercent),
        })),
        order.shippingCharges,
      );
      total = `${WEB_CURRENCY} ${formatAmount(Number(value))}`;
    }
    // Phone Work phase 3: what the order is for comes second, and the size and total share a
    // line, so the three facts read "Hemas · For restock low stock · 8 items · LKR 84,500.00".
    const purpose = poPurposeFact(order.purpose, order.purposeNote);
    const lines = purpose
      ? [order.supplier.name, purpose, total ? `${size} · ${total}` : size]
      : [order.supplier.name, size, ...(total ? [total] : [])];
    facts.set(`${PO_PREFIX}${order.id}`, lines);
  }
  const details = new Map(items.map((item) => [item.id, item.detail]));
  for (const transfer of transfers) {
    const id = `${TRANSFER_PREFIX}${transfer.id}`;
    const units = transfer.items.reduce((sum, line) => sum + line.qty, 0);
    facts.set(
      id,
      [
        details.get(id) ?? "",
        countText(transfer.items.length, "item"),
        countText(units, "unit"),
      ].filter(Boolean),
    );
  }
  return facts;
}

export function withDailyWorkFacts<T extends DailyWorkItem>(
  item: T,
  facts: Map<string, string[]>,
): T {
  const lines = facts.get(item.id);
  return lines ? { ...item, facts: lines } : item;
}
