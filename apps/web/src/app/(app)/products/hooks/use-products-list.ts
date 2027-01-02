"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiJson } from "@/lib/auth-client";
import { useAuth } from "@/lib/use-auth";
import { productsApi } from "../api/products-api";
import { PAGE_SIZE } from "../constants";
import {
  productFiltersToQueryParams,
  type FilterFacets,
  type ProductFilters,
} from "../products-filter-panel";
import type { Product, ProductList, ProductScope, ProductSummary, ProductView } from "../types";

/** Products page tab -> the API's `rangeStatus` filter value. */
export function scopeToRangeStatus(scope: ProductScope): "RANGED" | "REFERENCE" {
  return scope === "reference" ? "REFERENCE" : "RANGED";
}

export type ProductQuery = {
  q: string;
  filters: ProductFilters;
  scope: ProductScope;
  view?: ProductView | null;
  importId?: string | null;
  sortBy?: string;
  sortDir?: string;
};

/** Shared search, filter and sort params (list, filter options, CSV export, bulk actions). */
export function buildProductFilterParams({ q, filters, scope, view, importId, sortBy, sortDir }: ProductQuery) {
  const filterParams = productFiltersToQueryParams(filters);
  /*
   * The register ignores the filters that only fit stocked products, whether they were left on
   * from My products or came in a pasted link. A register row is never inactive and can never
   * hold stock, because stock arriving moves it into the range.
   */
  const isReference = scope === "reference";
  const params = new URLSearchParams({ status: isReference ? "all" : filterParams.status });
  params.set("rangeStatus", scopeToRangeStatus(scope));
  if (sortBy) {
    params.set("sortBy", sortBy);
    params.set("sortDir", sortDir || "asc");
  }
  if (q) params.set("q", q);
  if (view && !isReference) params.set("view", view);
  for (const key of ["brandName", "schedule", "categoryId", "commercialCategoryId", "tagId", "isControlled"] as const) {
    const value = filterParams[key];
    if (value) params.set(key, value);
  }
  if (filterParams.lowStock && !isReference) params.set("lowStock", "true");
  if (filterParams.requiresPrescription) params.set("requiresPrescription", "true");
  // Not a panel filter: a link from the import's last screen. See the API's `ProductFilterQuery.importId`.
  if (importId) params.set("importId", importId);
  return params;
}

export function useProductsList(query: ProductQuery, page: number) {
  const { branchId } = useAuth();
  const [products, setProducts] = useState<Product[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [filterFacets, setFilterFacets] = useState<FilterFacets | null>(null);
  const [summary, setSummary] = useState<ProductSummary | null>(null);
  /** The counts and filter options: the list works without them, but a failure is said. */
  const [secondaryError, setSecondaryError] = useState<string | null>(null);
  const turn = useRef(0);

  const listParams = (() => {
    const params = buildProductFilterParams(query);
    params.set("skip", String((page - 1) * PAGE_SIZE));
    params.set("take", String(PAGE_SIZE));
    return params.toString();
  })();
  const facetParams = buildProductFilterParams({ ...query, sortBy: undefined }).toString();

  const fetchProducts = useCallback(() => {
    // Only the newest request may fill the list: an older, slower one would undo it.
    const mine = ++turn.current;
    setLoading(true);
    setListError(null);
    apiJson<ProductList>(`/products?${listParams}`)
      .then((data) => {
        if (mine !== turn.current) return;
        setProducts(data.items);
        setTotal(data.total);
      })
      .catch((err) => {
        if (mine !== turn.current) return;
        setListError(err instanceof Error ? err.message : "Failed to load products");
        setProducts([]);
        setTotal(0);
      })
      .finally(() => {
        if (mine === turn.current) setLoading(false);
      });
  }, [listParams]);

  const fetchSummary = useCallback(() => {
    productsApi
      .summary()
      .then(setSummary)
      .catch(() => setSecondaryError("Couldn't load the product counts."));
  }, []);

  const fetchFacets = useCallback(() => {
    apiJson<FilterFacets>(`/catalog/facets?${facetParams}`)
      .then(setFilterFacets)
      .catch(() => setSecondaryError("Couldn't load the filter options, so some may be missing."));
  }, [facetParams]);

  useEffect(() => {
    fetchProducts();
    return () => {
      turn.current += 1;
    };
  }, [fetchProducts, branchId]);
  useEffect(() => fetchSummary(), [fetchSummary, branchId]);
  useEffect(() => fetchFacets(), [fetchFacets]);

  const reload = useCallback(() => {
    setSecondaryError(null);
    fetchProducts();
    fetchSummary();
    fetchFacets();
  }, [fetchProducts, fetchSummary, fetchFacets]);

  return { products, total, loading, listError, secondaryError, filterFacets, summary, reload };
}
