import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { Prisma, ProductRangeStatus, RoleName } from "@prisma/client";
import { AuditService } from "../audit/audit.service";
import { PrismaService } from "../prisma/prisma.service";
import { counterQuickKeys, QuickKeysService } from "./quick-keys.service";

const tenantId = "tenant-1";
const branchId = "00000000-0000-4000-8000-0000000000b1";
const otherBranch = "00000000-0000-4000-8000-0000000000b2";
const p = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;

const actor = (role: RoleName, at = branchId) => ({
  userId: "user-1",
  tenantId,
  branchRoles: [{ branchId: at, role }],
});

const product = (n: number, extra: Record<string, unknown> = {}) => ({
  id: p(n),
  name: `Product ${n}`,
  strength: null,
  unit: "strip",
  packLabel: null,
  isActive: true,
  rangeStatus: ProductRangeStatus.RANGED,
  ...extra,
});

const batch = (n: number, price: string, onHand: number, quarantined = 0, reserved = 0) => ({
  productId: p(n),
  sellingPrice: new Prisma.Decimal(price),
  stock: { onHandQty: onHand, quarantinedQty: quarantined, reservedQty: reserved },
});

type Row = { productIds: string[]; version: number; updatedAt: Date };

function setup({
  row = null as Row | null,
  products = [product(1), product(2), product(3)],
  batches = [] as ReturnType<typeof batch>[],
  branchExists = true,
} = {}) {
  let stored = row;
  const tx = {
    branchQuickKeys: {
      findUnique: jest.fn(async () => stored),
      create: jest.fn(async ({ data }: { data: { productIds: string[] } }) => {
        stored = { productIds: data.productIds, version: 1, updatedAt: new Date("2026-12-07T09:00:00Z") };
        return { version: 1 };
      }),
      updateMany: jest.fn(async ({ where, data }: { where: { version: number }; data: { productIds: string[] } }) => {
        if (!stored || stored.version !== where.version) return { count: 0 };
        stored = { ...stored, productIds: data.productIds, version: stored.version + 1 };
        return { count: 1 };
      }),
    },
  };
  const prisma = {
    branch: { findFirst: jest.fn(async () => (branchExists ? { id: branchId } : null)) },
    branchQuickKeys: { findUnique: tx.branchQuickKeys.findUnique },
    tenant: { findUnique: jest.fn(async () => ({ timezone: "Asia/Colombo" })) },
    product: {
      findMany: jest.fn(async ({ where }: { where: { id: { in: string[] } } }) =>
        products.filter((x) => where.id.in.includes(x.id)),
      ),
      count: jest.fn(async ({ where }: { where: { id: { in: string[] } } }) =>
        products.filter((x) => where.id.in.includes(x.id)).length,
      ),
    },
    batch: { findMany: jest.fn(async () => batches) },
    $transaction: jest.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
  };
  const audit = { log: jest.fn() };
  return {
    service: new QuickKeysService(prisma as unknown as PrismaService, audit as unknown as AuditService),
    prisma,
    tx,
    audit,
  };
}

describe("QuickKeysService", () => {
  it("has no keys at version 0 before anyone saves", async () => {
    const { service } = setup();
    await expect(service.get(tenantId, branchId)).resolves.toEqual({
      branchId,
      keys: [],
      version: 0,
      updatedAt: null,
    });
  });

  it("refuses a branch outside the tenant", async () => {
    const { service } = setup({ branchExists: false });
    await expect(service.get(tenantId, branchId)).rejects.toBeInstanceOf(NotFoundException);
  });

  it("shows each key as the counter will: the first FEFO batch's price, what's sellable, and why it can't add", async () => {
    const { service } = setup({
      row: { productIds: [p(2), p(1), p(3), p(4)], version: 3, updatedAt: new Date("2026-12-07T09:00:00Z") },
      products: [product(1), product(2), product(3, { isActive: false }), product(4, { rangeStatus: ProductRangeStatus.REFERENCE })],
      batches: [
        // Soonest expiry first; a batch with nothing sellable doesn't set the price.
        batch(2, "50.00", 4, 4),
        batch(2, "55.00", 10, 0, 2),
        batch(2, "60.00", 5),
      ],
    });
    const view = await service.get(tenantId, branchId);
    expect(view.version).toBe(3);
    expect(view.keys.map((k) => [k.key, k.productId, k.sellingPrice, k.available, k.problem])).toEqual([
      [1, p(2), "55.00", 13, null],
      [2, p(1), null, 0, "out_of_stock"],
      [3, p(3), null, 0, "inactive"],
      [4, p(4), null, 0, "not_ranged"],
    ]);
  });

  it("describes an unsaved list beside the saved version", async () => {
    const { service } = setup({
      row: { productIds: [p(1)], version: 2, updatedAt: new Date("2026-12-07T09:00:00Z") },
      batches: [batch(3, "12.50", 7)],
    });
    const view = await service.get(tenantId, branchId, [p(3), p(1), p(3)]);
    expect(view.version).toBe(2);
    expect(view.keys.map((k) => [k.productId, k.sellingPrice, k.problem])).toEqual([
      [p(3), "12.50", null],
      [p(1), null, "out_of_stock"],
    ]);
  });

  it("lets the branch's manager save the first list, and audits it with the change", async () => {
    const { service, tx, audit } = setup();
    const saved = await service.update(actor(RoleName.manager), branchId, {
      expectedVersion: 0,
      productIds: [p(3), p(1)],
    });
    expect(tx.branchQuickKeys.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ tenantId, branchId, productIds: [p(3), p(1)] }) }),
    );
    expect(saved.version).toBe(1);
    expect(saved.keys.map((k) => k.productId)).toEqual([p(3), p(1)]);
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        eventName: "branch.quick_keys_updated",
        entityId: branchId,
        payload: { fromVersion: 0, toVersion: 1, from: [], to: [p(3), p(1)] },
      }),
      tx,
    );
  });

  it("lets an owner change any branch's list, and refuses a stale version", async () => {
    const { service } = setup({ row: { productIds: [p(1)], version: 2, updatedAt: new Date() } });
    const owner = actor(RoleName.owner, otherBranch);
    await expect(service.update(owner, branchId, { expectedVersion: 2, productIds: [p(2)] })).resolves.toMatchObject({
      version: 3,
    });
    await expect(service.update(owner, branchId, { expectedVersion: 2, productIds: [p(1)] })).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it("refuses a manager of another branch, and anyone else", async () => {
    const { service } = setup();
    await expect(
      service.update(actor(RoleName.manager, otherBranch), branchId, { expectedVersion: 0, productIds: [] }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.update(actor(RoleName.pharmacist), branchId, { expectedVersion: 0, productIds: [] }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("refuses repeats, more than six, and products the pharmacy doesn't have", async () => {
    const { service } = setup();
    const manager = actor(RoleName.manager);
    await expect(service.update(manager, branchId, { expectedVersion: 0, productIds: [p(1), p(1)] })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(
      service.update(manager, branchId, { expectedVersion: 0, productIds: [1, 2, 3, 4, 5, 6, 7].map(p) }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.update(manager, branchId, { expectedVersion: 0, productIds: [p(9)] })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});

describe("counterQuickKeys", () => {
  it("gives the counter each key's product and name in key order, leaving out deleted products", async () => {
    const { prisma } = setup({
      row: { productIds: [p(3), p(9), p(1)], version: 1, updatedAt: new Date() },
    });
    await expect(counterQuickKeys(prisma as unknown as PrismaService, tenantId, branchId)).resolves.toEqual([
      { key: 1, productId: p(3), name: "Product 3" },
      { key: 3, productId: p(1), name: "Product 1" },
    ]);
  });
});

describe("starter quick keys (OB1 C4)", () => {
  it("puts best sellers first, then counter favourites, then what the branch holds, skipping keys already set and unsellable products", async () => {
    const products = [
      product(1),
      product(2, { name: "Paracetamol 500mg" }),
      product(3, { name: "Cetirizine 10mg" }),
      product(4),
      product(5),
      product(6),
      product(7),
      product(8),
    ];
    const { service, prisma } = setup({
      row: { productIds: [p(5)], version: 1, updatedAt: new Date() },
      products,
      // Product 8 has no sellable stock, so it is left out however it was picked.
      batches: [1, 2, 3, 4, 6, 7].map((n) => batch(n, "10.00", 20)),
    });
    (prisma as unknown as { $queryRaw: jest.Mock }).$queryRaw = jest
      .fn()
      .mockResolvedValueOnce([
        { productId: p(5), sold: 90 },
        { productId: p(1), sold: 40 },
        { productId: p(8), sold: 30 },
      ])
      .mockResolvedValueOnce([{ productId: p(6) }, { productId: p(4) }, { productId: p(7) }]);
    prisma.product.findMany = jest.fn(async ({ where }: { where: { id: { in?: string[]; notIn?: string[] } } }) =>
      where.id.in
        ? products.filter((x) => where.id.in!.includes(x.id))
        : products.filter((x) => /paracetamol|cetirizine/i.test(x.name) && !where.id.notIn!.includes(x.id)),
    ) as never;

    const keys = await service.suggest(tenantId, branchId);
    expect(keys.map((k) => [k.key, k.productId, k.why])).toEqual([
      [1, p(1), "best_seller"],
      [2, p(2), "counter_favourite"],
      [3, p(3), "counter_favourite"],
      [4, p(6), "in_stock"],
      [5, p(4), "in_stock"],
      [6, p(7), "in_stock"],
    ]);
    expect(keys[0]?.soldLast30Days).toBe(40);
  });
});
