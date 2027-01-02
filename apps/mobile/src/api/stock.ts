import { keepPreviousData, queryOptions } from "@tanstack/react-query";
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

/** Rows on one page of the list (Dec 17: pages with Previous and Next, not "Show more"). */
export const STOCK_PAGE_SIZE = 30;

export type StockProduct = {
  id: string;
  sku: string | null;
  /** The pack's barcode, when one is set (phone plan Phase 3: scan and offline search). */
  barcode?: string | null;
  /** Every code that scans as it, the box's too. */
  barcodes?: readonly string[];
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
  list: (branchId: string, chip: StockChip, q: string, page: number) =>
    ["stock", "list", branchId, chip, q, page] as const,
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

/** How many pages `total` products take; at least one, so an empty list is page 1 of 1. */
export function stockPageCount(total: number, size: number = STOCK_PAGE_SIZE): number {
  return Math.max(1, Math.ceil(total / size));
}

/**
 * One page of the list for one chip and search, counted from 0. The page on screen stays while
 * the next one loads, so Next doesn't blank the list.
 */
export function stockPageQuery(
  client: ApiClient,
  branchId: string,
  chip: StockChip,
  q: string,
  page: number,
) {
  const text = q.trim();
  return queryOptions<StockListResponse>({
    queryKey: stockKeys.list(branchId, chip, text, page),
    queryFn: ({ signal }) =>
      client.get<StockListResponse>("/inventory/stock-by-product", {
        branchId,
        query: stockListParams(chip, text, page * STOCK_PAGE_SIZE, STOCK_PAGE_SIZE),
        signal,
      }),
    placeholderData: keepPreviousData,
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
