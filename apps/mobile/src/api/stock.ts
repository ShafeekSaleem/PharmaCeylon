import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import type { ApiClient } from "./client";

/**
 * The Stock tab's reads (Dec 15 mockups, option 2), from the same endpoints the web's Inventory
 * page and the desktop counter's Stock page use. Both name one branch in `x-branch-id` and need
 * `inventory.view` there. Neither carries costs unless the person may see them (`costs.view`).
 */

export type StockStatus = "ok" | "low" | "out";

/** The chips above the list. "Expiring" is any product with a batch near its expiry date. */
export type StockChip = "all" | "low" | "out" | "expiring";

export const STOCK_CHIPS: readonly { chip: StockChip; label: string }[] = [
  { chip: "all", label: "All" },
  { chip: "low", label: "Low" },
  { chip: "out", label: "Out" },
  { chip: "expiring", label: "Expiring" },
];

/** Rows read at a time. More show with "Show more". */
export const STOCK_PAGE_SIZE = 30;

export type StockProduct = {
  id: string;
  sku: string | null;
  name: string;
  genericName: string | null;
  brandName: string | null;
  strength: string | null;
  dosageForm: string | null;
  unit: string | null;
  unitsPerPack?: number | null;
  packLabel?: string | null;
  reorderLevel: number;
  isControlled: boolean;
  requiresPrescription: boolean;
};

export type StockListRow = {
  productId: string;
  qtyOnHand: number;
  availableQty: number;
  quarantinedQty: number;
  reservedQty: number;
  expiredQty: number;
  stockStatus: StockStatus;
  reorderGap: number;
  batchCount: number;
  nearExpiryBatchCount: number;
  nextExpiry: string | null;
  lastSoldAt: string | null;
  /** Other branches with units to sell, most first; only branches this person may see. */
  otherBranches: { branchId: string; name: string; available: number }[];
  product: StockProduct;
};

export type StockListResponse = {
  items: StockListRow[];
  total: number;
  skip: number;
  take: number;
  expiryWarningDays: number;
};

export type StockBatch = {
  id: string;
  batchNo: string;
  expiryDate: string;
  sellingPrice: string;
  qtyOnHand: number;
  availableQty: number;
  quarantinedQty: number;
  reservedQty: number;
  daysToExpiry: number;
  expired: boolean;
  nearExpiry: boolean;
  isQuarantined: boolean;
  needsExpiryReview: boolean;
};

export type ProductStockResponse = {
  product: StockProduct;
  stockStatus: StockStatus;
  totals: {
    onHand: number;
    available: number;
    quarantined: number;
    reserved: number;
    expired: number;
    incoming: number;
    onOrder: number;
  };
  batches: StockBatch[];
  otherBranches: {
    branchId: string;
    name: string;
    code: string | null;
    onHand: number;
    available: number;
  }[];
};

export const stockKeys = {
  list: (branchId: string, chip: StockChip, q: string) =>
    ["stock", "list", branchId, chip, q] as const,
  counts: (branchId: string) => ["stock", "counts", branchId] as const,
  product: (branchId: string, productId: string) =>
    ["stock", "product", branchId, productId] as const,
};

/** The query string for one chip and search. */
export function stockListParams(chip: StockChip, q: string, skip: number, take: number) {
  const query: Record<string, string | number> = { skip, take, sort: "name", dir: "asc" };
  if (chip === "low" || chip === "out") query.status = chip;
  if (chip === "expiring") query.batchFilter = "expiring";
  const text = q.trim();
  if (text) query.q = text;
  return query;
}

/** Where the next page starts, or `undefined` once every product is loaded. */
export function nextStockSkip(page: StockListResponse): number | undefined {
  const next = page.skip + page.items.length;
  return page.items.length > 0 && next < page.total ? next : undefined;
}

/** The list for one chip and search, a page at a time ("Show more" reads the next). */
export function stockPagesQuery(client: ApiClient, branchId: string, chip: StockChip, q: string) {
  const text = q.trim();
  return infiniteQueryOptions({
    queryKey: stockKeys.list(branchId, chip, text),
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      client.get<StockListResponse>("/inventory/stock-by-product", {
        branchId,
        query: stockListParams(chip, text, pageParam, STOCK_PAGE_SIZE),
        signal,
      }),
    getNextPageParam: nextStockSkip,
  });
}

/** How many products each chip holds, for the numbers on the chips. */
export function stockCountsQuery(client: ApiClient, branchId: string) {
  return queryOptions<Record<StockChip, number>>({
    queryKey: stockKeys.counts(branchId),
    queryFn: async ({ signal }) => {
      const count = async (chip: StockChip) =>
        (
          await client.get<StockListResponse>("/inventory/stock-by-product", {
            branchId,
            query: stockListParams(chip, "", 0, 1),
            signal,
          })
        ).total;
      const [all, low, out, expiring] = await Promise.all(
        (["all", "low", "out", "expiring"] as const).map(count),
      );
      return { all, low, out, expiring };
    },
  });
}

export function productStockQuery(client: ApiClient, branchId: string, productId: string) {
  return queryOptions<ProductStockResponse>({
    queryKey: stockKeys.product(branchId, productId),
    queryFn: ({ signal }) =>
      client.get<ProductStockResponse>(
        `/inventory/products/${encodeURIComponent(productId)}/stock`,
        { branchId, signal },
      ),
  });
}
