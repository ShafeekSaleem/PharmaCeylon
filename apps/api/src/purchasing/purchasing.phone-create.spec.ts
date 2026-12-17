import { BadRequestException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { AuditService } from "../audit/audit.service";
import { PurchasingService } from "./purchasing.service";
import type { CreatePurchaseOrderDto } from "./dto/create-purchase-order.dto";

/**
 * Phone Work phase 3: a new purchase order says what it is for, the supplier list puts the ones
 * this branch used last first, and a new order for one supplier fills from everything they list.
 */
describe("PurchasingService — new orders from the phone", () => {
  let prisma: any;
  let service: PurchasingService;
  let created: Record<string, unknown> | null;
  let stockRead: { productTotals: jest.Mock };

  const baseDto = {
    supplierId: "sup-1",
    items: [{ productId: "prod-1", orderedQty: 10, unitCost: "100", taxPercent: 0 }],
  } as CreatePurchaseOrderDto;

  beforeEach(() => {
    created = null;
    stockRead = { productTotals: jest.fn() };
    prisma = {
      supplier: {
        findFirst: jest.fn().mockResolvedValue({ id: "sup-1", paymentTermsDays: 30 }),
        findMany: jest.fn(),
      },
      product: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: "prod-1", name: "Product 1", unitsPerPack: 1 }]),
      },
      purchaseOrder: { groupBy: jest.fn() },
      purchaseOrderItem: { findMany: jest.fn().mockResolvedValue([]) },
      tenant: { findUnique: jest.fn().mockResolvedValue({ timezone: "Asia/Colombo" }) },
      supplierProductPrice: { findMany: jest.fn().mockResolvedValue([]) },
      tenantSettings: { findUnique: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn(async (fn: (tx: any) => Promise<unknown>) =>
        fn({
          $queryRaw: jest.fn().mockResolvedValue([{ id: "po-1", next_value: 2 }]),
          documentSequence: {
            findUnique: jest.fn().mockResolvedValue(null),
            create: jest.fn(),
            update: jest.fn(),
          },
          purchaseOrder: {
            create: jest.fn(async ({ data }: any) => {
              created = data;
              return { id: "po-1", poNumber: "PO-1", status: data.status };
            }),
          },
        }),
      ),
    };
    const audit = { log: jest.fn() } as unknown as AuditService;
    service = new PurchasingService(prisma as never, audit, {} as never, stockRead as never);
  });

  const create = (dto: Partial<CreatePurchaseOrderDto>) =>
    service.createPurchaseOrder("t1", "b1", "u1", { ...baseDto, ...dto } as CreatePurchaseOrderDto);

  it("keeps what the order is for", async () => {
    await create({ purpose: "restock_low_stock", purposeNote: "  before the weekend " });
    expect(created).toMatchObject({
      purpose: "restock_low_stock",
      purposeNote: "before the weekend",
    });
  });

  it("refuses Other with no words, before anything is written", async () => {
    await expect(create({ purpose: "other", purposeNote: " " })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("leaves an order with no purpose as it was", async () => {
    await create({ purposeNote: "ignored" });
    expect(created).toMatchObject({ purpose: null, purposeNote: null });
  });

  it("lists active suppliers with when this branch last ordered from them", async () => {
    prisma.supplier.findMany.mockResolvedValue([
      { id: "s1", code: "A", name: "Alpha", leadTimeDays: 2 },
      { id: "s2", code: "H", name: "Hemas", leadTimeDays: 1 },
    ]);
    prisma.purchaseOrder.groupBy.mockResolvedValue([
      { supplierId: "s2", _max: { createdAt: new Date("2026-12-16T04:00:00Z") } },
    ]);
    const picks = await service.supplierPicks("t1", "b1");
    expect(prisma.supplier.findMany.mock.calls[0][0].where).toEqual({
      tenantId: "t1",
      status: "active",
    });
    expect(prisma.purchaseOrder.groupBy.mock.calls[0][0].where).toEqual({
      tenantId: "t1",
      branchId: "b1",
    });
    expect(picks).toEqual([
      { id: "s1", code: "A", name: "Alpha", leadTimeDays: 2, lastOrderedAt: null },
      {
        id: "s2",
        code: "H",
        name: "Hemas",
        leadTimeDays: 1,
        lastOrderedAt: "2026-12-16T04:00:00.000Z",
      },
    ]);
  });

  it("files a low product under the supplier asked for, when they list it", async () => {
    prisma.product.findMany.mockResolvedValue([
      { id: "p1", sku: "P1", name: "Panadol", reorderLevel: 20, unitsPerPack: 1, packLabel: null },
    ]);
    stockRead.productTotals.mockResolvedValue(new Map([["p1", { available: 3 }]]));
    const price = (supplierId: string, name: string, cost: string) => ({
      productId: "p1",
      supplierId,
      unitCost: new Prisma.Decimal(cost),
      supplierSku: null,
      supplier: { id: supplierId, code: name, name, status: "active", leadTimeDays: 2 },
    });
    prisma.supplierProductPrice.findMany.mockResolvedValue([
      price("cheap", "Cheap Co", "10"),
      price("hemas", "Hemas", "12"),
    ]);

    const anyone = await service.reorderSuggestions("t1", "b1");
    expect(anyone.suppliers.map((s) => s.supplier.id)).toEqual(["cheap"]);

    const asked = await service.reorderSuggestions("t1", "b1", { supplierId: "hemas" });
    expect(asked.suppliers.map((s) => s.supplier.id)).toEqual(["hemas"]);
    expect(asked.suppliers[0]!.items[0]).toMatchObject({ productId: "p1", unitCost: "12.00" });
  });
});
