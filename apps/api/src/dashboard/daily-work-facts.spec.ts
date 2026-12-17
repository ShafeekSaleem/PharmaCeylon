import { Prisma } from "@prisma/client";
import { loadDailyWorkFacts, withDailyWorkFacts } from "./daily-work-facts";
import { stubDailyWorkItem } from "./daily-work-test-item";

function prismaWith(orders: unknown[], transfers: unknown[]) {
  return {
    purchaseOrder: { findMany: jest.fn().mockResolvedValue(orders) },
    transfer: { findMany: jest.fn().mockResolvedValue(transfers) },
  };
}

const order = {
  id: "11111111-1111-4111-8111-111111111111",
  shippingCharges: new Prisma.Decimal(0),
  supplier: { name: "Global Pharma" },
  items: [
    {
      orderedQty: 10,
      unitCost: new Prisma.Decimal("100"),
      discountPercent: new Prisma.Decimal(0),
      taxPercent: new Prisma.Decimal(0),
    },
    {
      orderedQty: 2,
      unitCost: new Prisma.Decimal("50"),
      discountPercent: new Prisma.Decimal(0),
      taxPercent: new Prisma.Decimal(0),
    },
  ],
};

describe("loadDailyWorkFacts", () => {
  it("gives a purchase order its supplier, line count and total with costs.view", async () => {
    const prisma = prismaWith([order], []);
    const facts = await loadDailyWorkFacts(
      prisma as never,
      "tenant",
      [{ id: `po:${order.id}`, detail: "Global Pharma" }],
      true,
    );
    expect(facts.get(`po:${order.id}`)).toEqual(["Global Pharma", "2 items", "LKR 1,100.00"]);
    expect(prisma.transfer.findMany).not.toHaveBeenCalled();
  });

  it("leaves the total out without costs.view", async () => {
    const prisma = prismaWith([order], []);
    const facts = await loadDailyWorkFacts(
      prisma as never,
      "tenant",
      [{ id: `po:${order.id}`, detail: "Global Pharma" }],
      false,
    );
    expect(facts.get(`po:${order.id}`)).toEqual(["Global Pharma", "2 items"]);
  });

  it("puts what the order is for second, with the size and total on one line", async () => {
    const prisma = prismaWith([{ ...order, purpose: "restock_low_stock", purposeNote: null }], []);
    const facts = await loadDailyWorkFacts(
      prisma as never,
      "tenant",
      [{ id: `po:${order.id}`, detail: "Global Pharma" }],
      true,
    );
    expect(facts.get(`po:${order.id}`)).toEqual([
      "Global Pharma",
      "For restock low stock",
      "2 items · LKR 1,100.00",
    ]);
    const other = prismaWith([{ ...order, purpose: "other", purposeNote: "Clinic order" }], []);
    const noCost = await loadDailyWorkFacts(
      other as never,
      "tenant",
      [{ id: `po:${order.id}`, detail: "Global Pharma" }],
      false,
    );
    expect(noCost.get(`po:${order.id}`)).toEqual([
      "Global Pharma",
      "For: Clinic order",
      "2 items",
    ]);
  });

  it("gives a transfer its route, lines and units", async () => {
    const prisma = prismaWith([], [{ id: "t1", items: [{ qty: 4 }, { qty: 1 }] }]);
    const facts = await loadDailyWorkFacts(
      prisma as never,
      "tenant",
      [{ id: "transfer:t1", detail: "Kandy → Matale" }],
      true,
    );
    expect(facts.get("transfer:t1")).toEqual(["Kandy → Matale", "2 items", "5 units"]);
    expect(prisma.purchaseOrder.findMany).not.toHaveBeenCalled();
  });

  it("asks nothing when no row needs facts, and other rows keep their detail", async () => {
    const prisma = prismaWith([], []);
    const facts = await loadDailyWorkFacts(
      prisma as never,
      "tenant",
      [{ id: "refund:r1", detail: "INV-1 · LKR 100" }],
      true,
    );
    expect(facts.size).toBe(0);
    expect(prisma.purchaseOrder.findMany).not.toHaveBeenCalled();
    const item = stubDailyWorkItem({ id: "refund:r1" });
    expect(withDailyWorkFacts(item, facts)).toBe(item);
  });
});
