import { HttpException, Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import type { QuickEditDto } from "./dto/quick-edit.dto";
import { marginPercent } from "./product-price.util";
import { buildProductWhere, productViewWhere, type ProductView, type QuickEditView } from "./product-query.util";
import { ProductsService, type ProductListQuery } from "./products.service";

/** A percentage change is worked out on the page, so it needs every price it would move. */
const PRICE_SHEET_MAX = 5000;

export type QuickEditQuery = ProductListQuery;
export type QuickEditResult =
  | { productId: string; ok: true }
  | { productId: string; ok: false; code: string | null; message: string };

/** Many products at once, as a grid (PD1 #559). Each row saves whole or not at all, on its own. */
@Injectable()
export class ProductQuickEditService {
  private readonly logger = new Logger(ProductQuickEditService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly products: ProductsService,
  ) {}

  async list(tenantId: string, branchId: string | undefined, query: QuickEditQuery, opts: { canViewCost: boolean }) {
    const page = await this.products.list(tenantId, branchId, { ...query, rangeStatus: "RANGED" });
    const costs = opts.canViewCost ? await this.lastCosts(tenantId, page.items.map((row) => row.id)) : null;
    const own = branchId
      ? new Set((await this.prisma.productBranchPrice.findMany({
          where: { tenantId, branchId, productId: { in: page.items.map((row) => row.id) } }, select: { productId: true },
        })).map((row) => row.productId))
      : new Set<string>();
    return {
      ...page,
      items: page.items.map((row) => ({
        ...row,
        lastCost: costs?.get(row.id)?.toFixed(2) ?? null,
        marginPercent: costs ? marginPercent(row.sellingPrice, costs.get(row.id) ?? null) : null,
        /** This branch charges its own price, which a change here leaves alone. */
        hasBranchPrice: own.has(row.id),
      })),
    };
  }

  async counts(tenantId: string, branchId: string | undefined, opts: { canViewCost: boolean }) {
    const range = { tenantId, claimedBy: null, rangeStatus: "RANGED" as const };
    const count = async (view: ProductView | QuickEditView) =>
      this.prisma.product.count({ where: { ...range, AND: [await productViewWhere(this.prisma, tenantId, branchId, view)] } });
    const [total, noPrice, overMaximum, lowMargin] = await Promise.all([
      this.prisma.product.count({ where: range }), count("no_price"), count("over_max"),
      opts.canViewCost ? count("low_margin") : null,
    ]);
    return { total, noPrice, overMaximum, lowMargin };
  }

  /** Every price a list filter selects, for working out a percentage change before saving it. */
  async prices(tenantId: string, branchId: string | undefined, query: QuickEditQuery) {
    const { where, isEmpty } = await buildProductWhere(this.prisma, tenantId, branchId, { ...query, rangeStatus: "RANGED" });
    if (isEmpty) return { items: [], total: 0, max: PRICE_SHEET_MAX };
    const priced = { AND: [where, { sellingPrice: { not: null } }] };
    const [rows, total] = await Promise.all([
      this.prisma.product.findMany({
        where: priced, orderBy: [{ name: "asc" }, { id: "asc" }], take: PRICE_SHEET_MAX,
        select: { id: true, name: true, sellingPrice: true, maxRetailPrice: true },
      }),
      this.prisma.product.count({ where: priced }),
    ]);
    return {
      items: rows.map((row) => ({
        id: row.id, name: row.name, price: row.sellingPrice!.toFixed(2), maximum: row.maxRetailPrice?.toFixed(2) ?? null,
      })),
      total,
      max: PRICE_SHEET_MAX,
    };
  }

  async save(tenantId: string, userId: string, dto: QuickEditDto): Promise<{ results: QuickEditResult[] }> {
    const results: QuickEditResult[] = [];
    for (const row of dto.rows) {
      try {
        await this.products.update(tenantId, userId, row.productId, {
          ...(row.reorderLevel !== undefined ? { reorderLevel: row.reorderLevel } : {}),
          ...(row.barcode !== undefined ? { barcode: row.barcode } : {}),
          ...(row.sellingPrice !== undefined
            ? { prices: { sellingPrice: row.sellingPrice, applyTo: dto.applyTo ?? "stock" } }
            : {}),
        }, { priceSource: dto.source ?? "quick_edit", priceWas: row.priceWas });
        results.push({ productId: row.productId, ok: true });
      } catch (error) {
        results.push({ productId: row.productId, ok: false, ...this.refusal(error) });
      }
    }
    return { results };
  }

  private refusal(error: unknown): { code: string | null; message: string } {
    if (!(error instanceof HttpException) || error.getStatus() >= 500) {
      this.logger.error(error instanceof Error ? error.stack : String(error));
      return { code: null, message: "Couldn't save this one. Try again." };
    }
    const body = error.getResponse() as { code?: string; message?: string | string[] } | string;
    if (typeof body === "string") return { code: null, message: body };
    const message = Array.isArray(body.message) ? body.message[0] : body.message;
    return { code: body.code ?? null, message: message ?? error.message };
  }

  /** What was last paid for one unit, whichever branch received it. */
  private async lastCosts(tenantId: string, productIds: string[]) {
    const rows = productIds.length
      ? await this.prisma.batch.findMany({
          where: { tenantId, productId: { in: productIds }, costPrice: { gt: 0 } },
          orderBy: [{ productId: "asc" }, { receivedAt: "desc" }, { id: "asc" }],
          distinct: ["productId"],
          select: { productId: true, costPrice: true },
        })
      : [];
    return new Map(rows.map((row) => [row.productId, row.costPrice]));
  }
}
