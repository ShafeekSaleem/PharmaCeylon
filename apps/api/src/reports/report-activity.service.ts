import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

/** Has anything a report reads been recorded yet? Each flag is one indexed existence probe. */
export type ReportActivity = {
  sales: boolean;
  stock: boolean;
  purchases: boolean;
};

export function hasAnyReportActivity(activity: ReportActivity): boolean {
  return activity.sales || activity.stock || activity.purchases;
}

/**
 * OB1 E1: Reports on day one. Every report reads sales, the stock ledger or purchase orders, so
 * when none of the three has a row in scope the page shows ways to start instead of thirty empty
 * charts. `branchId` null means the whole pharmacy (an owner's "All branches").
 */
@Injectable()
export class ReportActivityService {
  constructor(private readonly prisma: PrismaService) {}

  async activity(
    tenantId: string,
    branchId: string | null,
  ): Promise<ReportActivity> {
    const where = { tenantId, ...(branchId ? { branchId } : {}) };
    const [sale, ledger, order] = await Promise.all([
      this.prisma.sale.findFirst({ where, select: { id: true } }),
      this.prisma.stockLedger.findFirst({ where, select: { id: true } }),
      this.prisma.purchaseOrder.findFirst({ where, select: { id: true } }),
    ]);
    return { sales: !!sale, stock: !!ledger, purchases: !!order };
  }
}
