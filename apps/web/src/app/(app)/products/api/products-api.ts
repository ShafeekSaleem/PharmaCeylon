import { apiJson } from "@/lib/auth-client";
import type {
  BarcodeLookup,
  LabelProduct,
  PriceChange,
  PriceSheet,
  Product,
  ProductBarcode,
  ProductCategory,
  ProductDetail,
  ProductList,
  ProductPrices,
  ProductSummary,
  QueueProduct,
  QuickEditChange,
  QuickEditCounts,
  QuickEditResult,
  QuickEditRow,
  UnknownBarcode,
} from "../types";

const JSON_HEADERS = { "Content-Type": "application/json" };

function send<T>(path: string, method: "POST" | "PATCH" | "DELETE", body?: unknown, key?: string): Promise<T> {
  return apiJson<T>(path, {
    method,
    headers: { ...JSON_HEADERS, ...(key ? { "Idempotency-Key": key } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

/** A code added to a product. `quantity` is the sellable units one scan stands for. */
export type NewBarcode = { code: string; quantity: number; label?: string | null; isPrimary?: boolean; moveHere?: boolean };

export type PriceChanges = {
  sellingPrice?: number;
  maxRetailPrice?: number | null;
  branchPrices?: Array<{ branchId: string; sellingPrice: number | null }>;
  applyTo?: "stock" | "deliveries";
};

export const productsApi = {
  summary: () => apiJson<ProductSummary>("/products/summary"),
  detail: (id: string) => apiJson<ProductDetail>(`/products/${id}/detail`),
  prices: (id: string) => apiJson<ProductPrices>(`/products/${id}/prices`),
  priceHistory: (id: string) => apiJson<PriceChange[]>(`/products/${id}/prices/history`),
  lookup: (code: string) => apiJson<BarcodeLookup>(`/products/barcodes/lookup?code=${encodeURIComponent(code)}`),

  /** What the shop sells, or what the register lists, for one typed search. */
  find: (q: string, range: "RANGED" | "REFERENCE", take: number) =>
    apiJson<ProductList>(
      `/products?${new URLSearchParams({ q, rangeStatus: range, take: String(take), status: "all" })}`,
    ),

  /** `genericName` (even empty) says this is a medicine. */
  guessCategory: (name: string, genericName?: string) =>
    apiJson<{ category: Pick<ProductCategory, "id" | "name" | "parentCategoryId"> | null }>(
      `/products/category-guess?${new URLSearchParams({ name, ...(genericName === undefined ? {} : { genericName }) })}`,
    ).then((res) => res.category),

  create: (body: Record<string, unknown>) => send<Product>("/products", "POST", body),
  addFromRegister: (id: string, body: Record<string, unknown>) =>
    send<Product>(`/products/reference/${id}/add`, "POST", body),
  update: (id: string, body: Record<string, unknown>) => send<Product>(`/products/${id}`, "PATCH", body),
  setPrices: (id: string, body: PriceChanges) => send<ProductPrices>(`/products/${id}/prices`, "PATCH", body),
  remove: (id: string) => send<unknown>(`/products/${id}`, "DELETE"),

  addBarcode: (id: string, body: NewBarcode) => send<ProductBarcode[]>(`/products/${id}/barcodes`, "POST", body),
  makeMainBarcode: (id: string, barcodeId: string) =>
    send<unknown>(`/products/${id}/barcodes/${barcodeId}`, "PATCH", { isPrimary: true }),
  removeBarcode: (id: string, barcodeId: string) => send<unknown>(`/products/${id}/barcodes/${barcodeId}`, "DELETE"),

  /** Products without a code, most in stock first. */
  barcodeQueue: (take: number) =>
    apiJson<{ items: QueueProduct[]; total: number }>(`/products/barcodes/queue?take=${take}`),
  /** A code of the pharmacy's own for each product that has none. */
  makeBarcodes: (productIds: string[]) =>
    send<{ codes: Array<{ productId: string; code: string; made: boolean }>; skipped: Array<{ productId: string; message: string }> }>(
      "/products/barcodes/own", "POST", { productIds }),
  labels: (ids: string[]) =>
    apiJson<{ pharmacyName: string; items: LabelProduct[] }>(`/products/labels?ids=${ids.join(",")}`),

  unknownBarcodes: () => apiJson<{ items: UnknownBarcode[] }>("/products/barcodes/unknown"),
  ignoreUnknownBarcode: (id: string) => send<unknown>(`/products/barcodes/unknown/${id}/ignore`, "POST", {}),

  quickEdit: (params: string) => apiJson<{ items: QuickEditRow[]; total: number }>(`/products/quick-edit?${params}`),
  quickEditCounts: () => apiJson<QuickEditCounts>("/products/quick-edit/counts"),
  /** Every price a filter selects, to work out a percentage change before saving it. */
  priceSheet: (params: string) => apiJson<PriceSheet>(`/products/quick-edit/prices?${params}`),
  saveQuickEdit: (body: {
    rows: QuickEditChange[];
    applyTo: "stock" | "deliveries";
    source: "quick_edit" | "percent";
  }) => send<{ results: QuickEditResult[] }>("/products/quick-edit", "POST", body),

  /** Stock already on the shelf, where the web still keeps the branch's stock. */
  openingStock: (
    row: { productId: string; qty: number; costPrice: number; sellingPrice: number; expiryDate: string; batchNo: string },
    key: string,
  ) =>
    send<unknown>(
      "/inventory/adjustments",
      "POST",
      {
        kind: "opening",
        productId: row.productId,
        qty: row.qty,
        newBatch: {
          batchNo: row.batchNo,
          expiryDate: row.expiryDate,
          costPrice: row.costPrice,
          sellingPrice: row.sellingPrice,
        },
      },
      key,
    ),

  /** The same at a branch that sells from PharmaCeylon POS: a counter posts the draft. */
  openingStockDraft: (
    row: {
      productId: string;
      name: string;
      categoryName: string | null;
      qty: number;
      costPrice: number;
      sellingPrice: number;
      expiryDate: string;
      batchNo: string;
    },
    key: string,
  ) =>
    send<unknown>(
      "/products/import/manual",
      "POST",
      {
        label: `Stock of ${row.name}`.slice(0, 120),
        rows: [{ ...row, rowNumber: 1, expiryDate: `${row.expiryDate}T00:00:00.000Z` }],
      },
      key,
    ),
};
