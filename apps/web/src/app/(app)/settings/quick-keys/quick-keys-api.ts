import { apiJson } from "@/lib/auth-client";
import type { ProductList } from "../../products/types";

/** Why a quick key can't add its product at the counter now (API `QuickKeyProblem`). */
export type QuickKeyProblem = "out_of_stock" | "inactive" | "not_ranged";

export type QuickKeyView = {
  key: number;
  productId: string;
  name: string;
  strength: string | null;
  unit: string | null;
  packLabel: string | null;
  sellingPrice: string | null;
  available: number;
  problem: QuickKeyProblem | null;
};

export type QuickKeysView = {
  branchId: string;
  keys: QuickKeyView[];
  version: number;
  updatedAt: string | null;
};

/** OB1 C4: a starter key, with why it was picked. */
export type QuickKeySuggestion = QuickKeyView & {
  why: "best_seller" | "counter_favourite" | "in_stock";
  soldLast30Days?: number;
};

const base = (branchId: string) => `/tenant/branches/${branchId}/quick-keys`;

/** UI1 #205, decision 2: a branch's quick keys (`tenant/branches/:branchId/quick-keys`). */
export const quickKeysApi = {
  get: (branchId: string) => apiJson<QuickKeysView>(base(branchId)),
  /** OB1 C4: up to six products to start from; nothing is saved. */
  suggested: (branchId: string) => apiJson<QuickKeySuggestion[]>(`${base(branchId)}/suggested`),
  /** An unsaved list, described as the counter would show it. */
  describe: (branchId: string, productIds: string[]) =>
    apiJson<QuickKeysView>(`${base(branchId)}?draft=${productIds.join(",")}`),
  save: (branchId: string, expectedVersion: number, productIds: string[]) =>
    apiJson<QuickKeysView>(base(branchId), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expectedVersion, productIds }),
    }),
  /** Products the pharmacy sells, for the "Add a product" search, with stock at this branch. */
  search: (branchId: string, q: string) => {
    const params = new URLSearchParams({ q, take: "8", skip: "0", rangeStatus: "RANGED", status: "active" });
    return apiJson<ProductList>(`/products?${params}`, { headers: { "x-branch-id": branchId } });
  },
};
