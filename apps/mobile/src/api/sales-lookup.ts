import { queryOptions } from "@tanstack/react-query";
import type { ApiClient } from "./client";

/** A sale in the list, as the web's Sales page reads it (`GET /sales/history`). */
export type SaleHit = {
  id: string;
  invoiceNo: string;
  status: string;
  soldAt: string;
  grandTotal: string;
  branch: { id: string; name: string };
  itemCount: number;
  customerName: string | null;
  customerPhone: string | null;
  sellerName: string;
  summary: string;
};

export type SaleHits = { items: SaleHit[]; total: number; page: number; pageSize: number };

/** One sale, as the web's sale page reads it (`GET /sales/history/:id`). */
export type SaleDetail = {
  id: string;
  invoiceNo: string;
  status: string;
  soldAt: string;
  subtotal: string;
  discountTotal: string;
  taxTotal: string;
  grandTotal: string;
  branch: { id: string; name: string };
  customer: { id: string; fullName: string; phone: string | null } | null;
  seller: { id: string; fullName: string };
  dispenser: { id: string; fullName: string } | null;
  prescription: { id: string; rxNumber: string | null } | null;
  items: {
    id: string;
    qty: number;
    unitPrice: string;
    lineTotal: string;
    product: { id: string; name: string };
    batch: { id: string; batchNo: string; expiryDate: string };
  }[];
  payments: { id: string; method: string; amount: string }[];
  refunds: { id: string; returnNumber: string; amount: string; createdAt: string }[];
};

export type SaleSearch = { by: "invoice" | "phone"; text: string };

/**
 * Phone plan Phase 3 item 4: find a sale by invoice number or customer phone, read only. The
 * web's own Sales page reads (`sales.view` at each branch); the picked branch narrows it, and
 * "All branches" looks at every branch the person may view. Not kept for offline.
 */
export function saleSearchQuery(client: ApiClient, branchId: string | null, search: SaleSearch) {
  return queryOptions<SaleHits>({
    queryKey: ["owner", "sales", branchId ?? "all", search.by, search.text],
    queryFn: ({ signal }) =>
      client.get<SaleHits>("/sales/history", {
        branchId: null,
        signal,
        query: {
          branchId: branchId ?? "all",
          pageSize: 20,
          ...(search.by === "phone" ? { customerPhone: search.text } : { invoiceNo: search.text }),
        },
      }),
    staleTime: 30_000,
  });
}

export function saleDetailQuery(client: ApiClient, id: string) {
  return queryOptions<SaleDetail>({
    queryKey: ["owner", "sale", id],
    queryFn: ({ signal }) =>
      client.get<SaleDetail>(`/sales/history/${encodeURIComponent(id)}`, { branchId: null, signal }),
    staleTime: 30_000,
  });
}
