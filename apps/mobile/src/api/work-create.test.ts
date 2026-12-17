import type { ApiClient } from "./client";
import {
  askBranchForLines,
  createPurchaseOrder,
  createStocktake,
  createTransfer,
  peopleForKindQuery,
  reorderForSupplierQuery,
} from "./work-create";

const run = (query: { queryFn?: unknown }) =>
  (query.queryFn as (context: { signal: AbortSignal }) => Promise<unknown>)({
    signal: new AbortController().signal,
  });

describe("+ New calls (phase 3)", () => {
  it("fills an order from the supplier's own group of low products", async () => {
    const get = jest.fn(async () => ({
      suppliers: [
        { supplier: { id: "other" }, items: [{ productId: "x" }] },
        { supplier: { id: "hemas" }, items: [{ productId: "p1" }] },
      ],
    }));
    const items = await run(
      reorderForSupplierQuery({ get } as unknown as ApiClient, "b1", "hemas"),
    );
    expect(get).toHaveBeenCalledWith(
      "/purchasing/reorder-suggestions",
      expect.objectContaining({ branchId: "b1", query: { supplierId: "hemas" } }),
    );
    expect(items).toEqual([{ productId: "p1" }]);
  });

  it("sends the purpose and lines in units, and lets the supplier price them", async () => {
    const post = jest.fn(async () => ({ id: "po1", poNumber: "PO-1", status: "draft" }));
    await createPurchaseOrder({ post } as unknown as ApiClient, "b1", {
      supplierId: "hemas",
      purpose: "restock_low_stock",
      purposeNote: " ",
      expectedOn: "2026-12-19",
      priority: "normal",
      notes: "",
      supplierReference: "",
      submit: true,
      lines: [{ productId: "p1", qty: 20 }],
    });
    expect(post).toHaveBeenCalledWith(
      "/purchasing/purchase-orders",
      {
        supplierId: "hemas",
        purpose: "restock_low_stock",
        purposeNote: null,
        expectedOn: "2026-12-19",
        priority: "normal",
        notes: null,
        supplierReference: null,
        submitForApproval: true,
        items: [{ productId: "p1", orderedQty: 20 }],
      },
      { branchId: "b1" },
    );
  });

  it("sends a transfer from the branch that sends", async () => {
    const post = jest.fn(async () => ({ id: "t1" }));
    await createTransfer({ post } as unknown as ApiClient, "matale", {
      toBranchId: "kandy",
      notes: "Reason: Low stock there.",
      items: [{ productId: "p1", batchId: "bt1", qty: 5 }],
    });
    expect(post).toHaveBeenCalledWith(
      "/transfers",
      {
        toBranchId: "kandy",
        notes: "Reason: Low stock there.",
        items: [{ productId: "p1", batchId: "bt1", qty: 5 }],
      },
      { branchId: "matale" },
    );
  });

  it("asks for each product in turn and keeps going after a refusal", async () => {
    const post = jest
      .fn()
      .mockResolvedValueOnce({ id: "r1" })
      .mockRejectedValueOnce(new Error("Already asked."))
      .mockResolvedValueOnce({ id: "r3" });
    const result = await askBranchForLines({ post } as unknown as ApiClient, "matale", {
      fromBranchId: "kandy",
      neededBy: null,
      note: "",
      lines: [
        { productId: "a", name: "A", qty: 1 },
        { productId: "b", name: "B", qty: 2 },
        { productId: "c", name: "C", qty: 3 },
      ],
    });
    expect(post).toHaveBeenCalledTimes(3);
    expect(result.sent.map((r) => r.id)).toEqual(["r1", "r3"]);
    expect(result.failed).toEqual([{ name: "B", message: "Already asked." }]);
  });

  it("starts a stocktake with its counters and reads the people picker by kind", async () => {
    const post = jest.fn(async () => ({ id: "s1", status: "draft" }));
    await createStocktake({ post } as unknown as ApiClient, "b1", {
      title: "Shelf B count",
      scope: "cycle",
      areaLabel: "Shelf B",
      expectedCompletionAt: "2026-12-19",
      counterIds: ["u1"],
      notes: "",
    });
    expect(post).toHaveBeenCalledWith(
      "/stocktakes",
      {
        title: "Shelf B count",
        scope: "cycle",
        areaLabel: "Shelf B",
        expectedCompletionAt: "2026-12-19",
        counterIds: ["u1"],
        notes: null,
      },
      { branchId: "b1" },
    );
    const get = jest.fn(async () => []);
    await run(peopleForKindQuery({ get } as unknown as ApiClient, "b1", "stocktake.count"));
    expect(get).toHaveBeenCalledWith(
      "/dashboard/work/people",
      expect.objectContaining({ branchId: "b1", query: { kind: "stocktake.count" } }),
    );
  });
});
