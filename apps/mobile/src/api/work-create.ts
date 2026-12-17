import { queryOptions } from "@tanstack/react-query";
import type {
  DailyWorkAssigneeCandidate,
  ExpiryPlanResponse,
  PoPurpose,
  StockRequestView,
  SupplierPick,
} from "@pharmaceylon/shared";
import type { ApiClient } from "./client";
import type { ProductStockResponse, StockListResponse } from "./stock";

/**
 * Phone Work phase 3, "+ New": the reads that fill each form and the calls that create the work.
 * Every call names the branch the work is for in `x-branch-id`; the API checks permission there.
 */

export const createKeys = {
  suppliers: (branchId: string) => ["new-work", "suppliers", branchId] as const,
  reorder: (branchId: string, supplierId: string) =>
    ["new-work", "reorder", branchId, supplierId] as const,
  prices: (branchId: string, supplierId: string) =>
    ["new-work", "prices", branchId, supplierId] as const,
  short: (branchId: string) => ["new-work", "short", branchId] as const,
  people: (branchId: string, kind: string) => ["new-work", "people", branchId, kind] as const,
};

export type SupplierChoice = SupplierPick & { code: string };

/** `GET /purchasing/supplier-picks`: active suppliers with when this branch last ordered. */
export function supplierPicksQuery(client: ApiClient, branchId: string) {
  return queryOptions<SupplierChoice[]>({
    queryKey: createKeys.suppliers(branchId),
    queryFn: ({ signal }) =>
      client.get<SupplierChoice[]>("/purchasing/supplier-picks", { branchId, signal }),
    staleTime: 60_000,
  });
}

export type ReorderItem = {
  productId: string;
  sku: string;
  name: string;
  available: number;
  reorderLevel: number;
  suggestedQty: number;
  suggestedPacks: number | null;
  unitsPerPack: number;
  packLabel: string | null;
  unitCost: string | null;
  reason: string;
};

export type ReorderResponse = {
  suppliers: {
    supplier: { id: string; code: string; name: string; leadTimeDays: number };
    items: ReorderItem[];
  }[];
  unassigned?: ReorderItem[];
};

/**
 * `GET /purchasing/reorder-suggestions?supplierId=`: what is low here, with each product the
 * supplier lists filed under them. The form takes that supplier's items only.
 */
export function reorderForSupplierQuery(client: ApiClient, branchId: string, supplierId: string) {
  return queryOptions<ReorderItem[]>({
    queryKey: createKeys.reorder(branchId, supplierId),
    queryFn: async ({ signal }) => {
      const response = await client.get<ReorderResponse>("/purchasing/reorder-suggestions", {
        branchId,
        query: { supplierId },
        signal,
      });
      return response.suppliers.find((group) => group.supplier.id === supplierId)?.items ?? [];
    },
  });
}

export type SupplierPrice = {
  productId: string;
  unitCost: string;
  unitsPerPack: number;
  discountPercent: number;
};

/** `GET /purchasing/supplier-prices`: the supplier's price per product, for the total. */
export function supplierPricesQuery(client: ApiClient, branchId: string, supplierId: string) {
  return queryOptions<Map<string, SupplierPrice>>({
    queryKey: createKeys.prices(branchId, supplierId),
    queryFn: async ({ signal }) => {
      const rows = await client.get<SupplierPrice[]>("/purchasing/supplier-prices", {
        branchId,
        query: { supplierId },
        signal,
      });
      return new Map(rows.map((row) => [row.productId, row]));
    },
  });
}

/**
 * What is short at a branch (low and none left, 30 of each), from the Stock tab's list. Each row
 * carries the other branches that have some to sell.
 */
export function shortStockQuery(client: ApiClient, branchId: string) {
  return queryOptions<StockListResponse["items"]>({
    queryKey: createKeys.short(branchId),
    queryFn: async ({ signal }) => {
      const read = (status: "low" | "out") =>
        client.get<StockListResponse>("/inventory/stock-by-product", {
          branchId,
          query: { skip: 0, take: 30, sort: "name", dir: "asc", status },
          signal,
        });
      const [out, low] = await Promise.all([read("out"), read("low")]);
      return [...out.items, ...low.items];
    },
  });
}

/** Products by name or barcode at a branch, for "Add a product". */
export function searchProducts(
  client: ApiClient,
  branchId: string,
  q: string,
  signal?: AbortSignal,
): Promise<StockListResponse["items"]> {
  return client
    .get<StockListResponse>("/inventory/stock-by-product", {
      branchId,
      query: { skip: 0, take: 12, sort: "name", dir: "asc", q: q.trim() },
      signal,
    })
    .then((response) => response.items);
}

/** One product's batches at a branch, for picking what a transfer sends. */
export function productBatches(
  client: ApiClient,
  branchId: string,
  productId: string,
): Promise<ProductStockResponse> {
  return client.get<ProductStockResponse>(
    `/inventory/products/${encodeURIComponent(productId)}/stock`,
    { branchId },
  );
}

/** `GET /dashboard/work/people?kind=`: the people picker for work that doesn't exist yet. */
export function peopleForKindQuery(client: ApiClient, branchId: string, kind: string) {
  return queryOptions<DailyWorkAssigneeCandidate[]>({
    queryKey: createKeys.people(branchId, kind),
    queryFn: ({ signal }) =>
      client.get<DailyWorkAssigneeCandidate[]>("/dashboard/work/people", {
        branchId,
        query: { kind },
        signal,
      }),
    staleTime: 30_000,
  });
}

export type NewPurchaseOrder = {
  supplierId: string;
  purpose: PoPurpose;
  purposeNote: string;
  expectedOn: string | null;
  priority: "normal" | "high" | "urgent";
  notes: string;
  supplierReference: string;
  /** Send for approval, or keep as a draft. */
  submit: boolean;
  lines: { productId: string; qty: number }[];
};

export type CreatedPurchaseOrder = { id: string; poNumber: string; status: string };

/** `POST /purchasing/purchase-orders`. The supplier's own prices fill each line's cost. */
export function createPurchaseOrder(
  client: ApiClient,
  branchId: string,
  order: NewPurchaseOrder,
): Promise<CreatedPurchaseOrder> {
  return client.post<CreatedPurchaseOrder>(
    "/purchasing/purchase-orders",
    {
      supplierId: order.supplierId,
      purpose: order.purpose,
      purposeNote: order.purposeNote.trim() || null,
      expectedOn: order.expectedOn,
      priority: order.priority,
      notes: order.notes.trim() || null,
      supplierReference: order.supplierReference.trim() || null,
      submitForApproval: order.submit,
      items: order.lines.map((line) => ({ productId: line.productId, orderedQty: line.qty })),
    },
    { branchId },
  );
}

export type CreatedTransfer = { id: string; transferNumber: string; status: string };

/** `POST /transfers` from the branch that sends; the batches are picked before this. */
export function createTransfer(
  client: ApiClient,
  fromBranchId: string,
  input: {
    toBranchId: string;
    notes: string;
    items: { productId: string; batchId: string; qty: number }[];
    /** Phase 3b: the other branch's request this transfer answers. */
    stockRequestId?: string | null;
  },
): Promise<CreatedTransfer> {
  return client.post<CreatedTransfer>(
    "/transfers",
    {
      toBranchId: input.toBranchId,
      notes: input.notes,
      items: input.items,
      ...(input.stockRequestId ? { stockRequestId: input.stockRequestId } : {}),
    },
    { branchId: fromBranchId },
  );
}

/**
 * Phase 3b: the batches behind the "Plan N batches expiring" suggestion
 * (`GET /dashboard/work/expiry-plan`), soonest first.
 */
export function expiryPlanQuery(client: ApiClient, branchId: string) {
  return queryOptions<ExpiryPlanResponse>({
    queryKey: ["daily-work", "expiry-plan", branchId],
    queryFn: ({ signal }) =>
      client.get<ExpiryPlanResponse>("/dashboard/work/expiry-plan", { branchId, signal }),
    staleTime: 60_000,
  });
}

/**
 * Ask another branch for several products: one request each (`POST /stock-requests`), one after
 * another so a refusal names its product. Returns what went and what didn't.
 */
export async function askBranchForLines(
  client: ApiClient,
  branchId: string,
  input: {
    fromBranchId: string;
    neededBy: string | null;
    note: string;
    lines: { productId: string; name: string; qty: number }[];
  },
): Promise<{ sent: StockRequestView[]; failed: { name: string; message: string }[] }> {
  const sent: StockRequestView[] = [];
  const failed: { name: string; message: string }[] = [];
  for (const line of input.lines) {
    try {
      sent.push(
        await client.post<StockRequestView>(
          "/stock-requests",
          {
            fromBranchId: input.fromBranchId,
            productId: line.productId,
            qty: line.qty,
            neededBy: input.neededBy,
            note: input.note.trim() || null,
          },
          { branchId },
        ),
      );
    } catch (error) {
      failed.push({
        name: line.name,
        message: error instanceof Error && error.message ? error.message : "Couldn't ask.",
      });
    }
  }
  return { sent, failed };
}

export type CreatedStocktake = { id: string; stocktakeNumber?: string; status: string };

/** `POST /stocktakes`. The counting itself stays on the desktop. */
export function createStocktake(
  client: ApiClient,
  branchId: string,
  input: {
    title: string;
    scope: string;
    areaLabel: string | null;
    expectedCompletionAt: string | null;
    counterIds: string[];
    batchIds?: string[];
    notes: string;
  },
): Promise<CreatedStocktake> {
  return client.post<CreatedStocktake>(
    "/stocktakes",
    {
      title: input.title,
      scope: input.scope,
      areaLabel: input.areaLabel,
      expectedCompletionAt: input.expectedCompletionAt,
      counterIds: input.counterIds,
      ...(input.batchIds ? { batchIds: input.batchIds } : {}),
      notes: input.notes.trim() || null,
    },
    { branchId },
  );
}
