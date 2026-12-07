import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma, ProductRangeStatus, RoleName } from "@prisma/client";
import { AuditService } from "../audit/audit.service";
import { businessToday, safeTimeZone } from "../common/business-date.util";
import { PrismaService } from "../prisma/prisma.service";
import { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { UpdateQuickKeysDto } from "./dto/quick-keys.dto";

export const MAX_QUICK_KEYS = 6;

/** Why a quick key can't add its product at the counter right now; null when it can. */
export type QuickKeyProblem = "out_of_stock" | "inactive" | "not_ranged";

export type QuickKeyView = {
  /** 1–6: Ctrl + key. */
  key: number;
  productId: string;
  name: string;
  strength: string | null;
  unit: string | null;
  packLabel: string | null;
  /** The price the counter shows: the selling price of the batch it sells first (FEFO). */
  sellingPrice: string | null;
  /** Units the counter may sell now. */
  available: number;
  problem: QuickKeyProblem | null;
};

export type QuickKeysView = {
  branchId: string;
  keys: QuickKeyView[];
  version: number;
  updatedAt: string | null;
};

/** What a counter needs to draw a quick key: the rest it reads from its product list. */
export type CounterQuickKey = { key: number; productId: string; name: string };

type Actor = Pick<RequestUser, "userId" | "tenantId" | "branchRoles">;

/**
 * Quick keys (Epic UI1 #205, decision 2): up to six products per branch that a counter adds with
 * Ctrl + 1–6 on an empty sale. A manager of the branch or an owner chooses them; anyone who can
 * see the branch can read them. Each save names the version its form loaded, and the audit event
 * commits with it. Counters get the list with their product list (`GET /sales/pos/catalog`), so a
 * change reaches them at the next refresh.
 */
@Injectable()
export class QuickKeysService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /**
   * The saved list, or with `draft` an unsaved one described the same way (price, stock, problem)
   * beside the saved version, so the settings form can show a key before it is saved.
   */
  async get(tenantId: string, branchId: string, draft?: string[]): Promise<QuickKeysView> {
    await this.findBranch(tenantId, branchId);
    const row = await this.prisma.branchQuickKeys.findUnique({
      where: { tenantId_branchId: { tenantId, branchId } },
      select: { productIds: true, version: true, updatedAt: true },
    });
    const ids = draft ? [...new Set(draft.map((id) => id.toLowerCase()))].slice(0, MAX_QUICK_KEYS) : null;
    return {
      branchId,
      keys: await this.describe(tenantId, branchId, ids ?? row?.productIds ?? []),
      version: row?.version ?? 0,
      updatedAt: row?.updatedAt.toISOString() ?? null,
    };
  }

  async update(
    actor: Actor,
    branchId: string,
    dto: UpdateQuickKeysDto,
  ): Promise<QuickKeysView> {
    const tenantId = actor.tenantId;
    await this.findBranch(tenantId, branchId);
    assertMayChoose(actor, branchId);

    const productIds = dto.productIds.map((id) => id.toLowerCase());
    if (productIds.length > MAX_QUICK_KEYS)
      throw new BadRequestException(`A branch can have at most ${MAX_QUICK_KEYS} quick keys.`);
    if (new Set(productIds).size !== productIds.length)
      throw new BadRequestException("A product can be on only one quick key.");
    if (productIds.length) {
      const found = await this.prisma.product.count({
        where: { tenantId, id: { in: productIds } },
      });
      if (found !== productIds.length)
        throw new BadRequestException("One of the products wasn't found. Reload the page and choose again.");
    }

    await this.prisma.$transaction(async (tx) => {
      const before = await tx.branchQuickKeys.findUnique({
        where: { tenantId_branchId: { tenantId, branchId } },
        select: { productIds: true, version: true },
      });
      const current = before?.version ?? 0;
      if (current !== dto.expectedVersion) throw stale();

      let version: number;
      if (!before) {
        try {
          const row = await tx.branchQuickKeys.create({
            data: { tenantId, branchId, productIds, version: 1, updatedByUserId: actor.userId },
            select: { version: true },
          });
          version = row.version;
        } catch (error) {
          // Someone else saved the first list between our read and write.
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")
            throw stale();
          throw error;
        }
      } else {
        const changed = await tx.branchQuickKeys.updateMany({
          where: { tenantId, branchId, version: dto.expectedVersion },
          data: { productIds, version: { increment: 1 }, updatedByUserId: actor.userId },
        });
        if (changed.count !== 1) throw stale();
        version = current + 1;
      }

      await this.audit.log(
        {
          tenantId,
          actorUserId: actor.userId,
          eventName: "branch.quick_keys_updated",
          entityName: "branch",
          entityId: branchId,
          payload: {
            fromVersion: current,
            toVersion: version,
            from: before?.productIds ?? [],
            to: productIds,
          } as Prisma.InputJsonValue,
        },
        tx,
      );
    });
    return this.get(tenantId, branchId);
  }

  /** Each key as the counter will show it, with what stops it adding its product. */
  private async describe(
    tenantId: string,
    branchId: string,
    productIds: string[],
  ): Promise<QuickKeyView[]> {
    if (!productIds.length) return [];
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { timezone: true },
    });
    const todayUtc = businessToday(safeTimeZone(tenant?.timezone));
    const [products, batches] = await Promise.all([
      this.prisma.product.findMany({
        where: { tenantId, id: { in: productIds } },
        select: {
          id: true,
          name: true,
          strength: true,
          unit: true,
          packLabel: true,
          isActive: true,
          rangeStatus: true,
        },
      }),
      // The counter's own rule (PosService.catalog): sellable batches, soonest expiry first.
      this.prisma.batch.findMany({
        where: {
          tenantId,
          branchId,
          productId: { in: productIds },
          needsExpiryReview: false,
          expiryDate: { gte: todayUtc },
          stock: { is: { onHandQty: { gt: 0 } } },
        },
        select: {
          productId: true,
          sellingPrice: true,
          stock: { select: { onHandQty: true, quarantinedQty: true, reservedQty: true } },
        },
        orderBy: { expiryDate: "asc" },
      }),
    ]);

    const stock = new Map<string, { available: number; price: string | null }>();
    for (const batch of batches) {
      const qty = batch.stock
        ? batch.stock.onHandQty - batch.stock.quarantinedQty - batch.stock.reservedQty
        : 0;
      if (qty <= 0) continue;
      const entry = stock.get(batch.productId) ?? { available: 0, price: null };
      entry.available += qty;
      entry.price ??= batch.sellingPrice.toFixed(2);
      stock.set(batch.productId, entry);
    }

    const byId = new Map(products.map((p) => [p.id, p]));
    return productIds.flatMap((id, i) => {
      const p = byId.get(id);
      if (!p) return [];
      const s = stock.get(id);
      const problem: QuickKeyProblem | null = !p.isActive
        ? "inactive"
        : p.rangeStatus !== ProductRangeStatus.RANGED
          ? "not_ranged"
          : !s
            ? "out_of_stock"
            : null;
      return [
        {
          key: i + 1,
          productId: id,
          name: p.name,
          strength: p.strength,
          unit: p.unit,
          packLabel: p.packLabel,
          sellingPrice: s?.price ?? null,
          available: p.isActive ? (s?.available ?? 0) : 0,
          problem,
        },
      ];
    });
  }

  private async findBranch(tenantId: string, branchId: string) {
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, tenantId },
      select: { id: true },
    });
    if (!branch) throw new NotFoundException("Branch not found");
  }
}

/**
 * The branch's keys for a counter, in key order; products since deleted are left out. A plain
 * function so the counter's product list (PosService.catalog) can read it without this module.
 */
export async function counterQuickKeys(
  prisma: Pick<PrismaService, "branchQuickKeys" | "product">,
  tenantId: string,
  branchId: string,
): Promise<CounterQuickKey[]> {
  const row = await prisma.branchQuickKeys.findUnique({
    where: { tenantId_branchId: { tenantId, branchId } },
    select: { productIds: true },
  });
  const ids = row?.productIds ?? [];
  if (!ids.length) return [];
  const products = await prisma.product.findMany({
    where: { tenantId, id: { in: ids } },
    select: { id: true, name: true },
  });
  const byId = new Map(products.map((p) => [p.id, p]));
  return ids.flatMap((id, i) => {
    const product = byId.get(id);
    return product ? [{ key: i + 1, productId: id, name: product.name }] : [];
  });
}

/** `tenant.branches_manage` only says the caller holds it somewhere; this is the branch rule. */
function assertMayChoose(actor: Actor, branchId: string) {
  if (actor.branchRoles.some((br) => br.role === RoleName.owner)) return;
  if (actor.branchRoles.some((br) => br.branchId === branchId && br.role === RoleName.manager)) return;
  throw new ForbiddenException("Only an owner, or the branch's manager, can choose its quick keys.");
}

function stale() {
  return new ConflictException(
    "Someone else changed this branch's quick keys. Reload them before saving again.",
  );
}
