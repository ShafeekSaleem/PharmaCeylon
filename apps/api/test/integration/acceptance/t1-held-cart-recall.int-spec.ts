import { HeldSalesService } from "../../../src/sales/held-sales.service";
import { createPrisma, createTenant, type TenantFixture } from "../fixtures";

/**
 * T1 #275, from P2 #48: "held-cart recall/claim is atomic". Two counters at one branch both
 * reach for the same held cart: exactly one gets it, and it is gone for everyone after.
 */
const prisma = createPrisma();
const held = new HeldSalesService(prisma as never);
let fx: TenantFixture;

beforeAll(async () => {
  fx = await createTenant(prisma, "t1-held-cart");
});
afterAll(async () => prisma.$disconnect());

const hold = () =>
  held.hold(fx.tenantId, fx.mainBranchId, fx.clerkId, {
    label: "Mrs Perera",
    itemCount: 1,
    total: "150.00",
    lines: [{ productId: fx.productId, qty: 10, unitPrice: "15.00" }],
  });

describe("T1: recalling a held cart", () => {
  it("gives a cart recalled from several counters at once to exactly one of them", async () => {
    for (let round = 0; round < 5; round++) {
      const { id } = await hold();
      const results = await Promise.allSettled(
        Array.from({ length: 4 }, () => held.recall(fx.tenantId, fx.mainBranchId, id)),
      );
      const won = results.filter((r) => r.status === "fulfilled");
      expect(won).toHaveLength(1);
      expect((won[0] as PromiseFulfilledResult<{ id: string; payload: unknown }>).value).toMatchObject({
        id,
        payload: { lines: [{ productId: fx.productId, qty: 10 }] },
      });
      expect(await prisma.heldSale.count({ where: { tenantId: fx.tenantId, id } })).toBe(0);
    }
  });

  it("is not recalled, read or discarded from another branch, and stays for its own", async () => {
    const { id } = await hold();
    await expect(held.recall(fx.tenantId, fx.otherBranchId, id)).rejects.toThrow();
    await expect(held.getOne(fx.tenantId, fx.otherBranchId, id)).rejects.toThrow();
    await expect(held.discard(fx.tenantId, fx.otherBranchId, id)).rejects.toThrow();
    expect((await held.list(fx.tenantId, fx.otherBranchId)).some((row) => row.id === id)).toBe(false);
    await expect(held.recall(fx.tenantId, fx.mainBranchId, id)).resolves.toMatchObject({ id });
  });
});
