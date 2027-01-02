"use client";

import { useCallback, useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { SortDir } from "@/components/ui";
import {
  EMPTY_PRODUCT_FILTERS,
  type ProductFilters,
} from "../products-filter-panel";
import { PRODUCT_VIEWS } from "../constants";
import type { ProductScope, ProductView } from "../types";

function parseList(value: string | null): string[] {
  if (!value?.trim()) return [];
  return [...new Set(value.split(",").map((s) => s.trim()).filter(Boolean))];
}

function parseFilters(params: URLSearchParams): ProductFilters {
  const status = parseList(params.get("status")) as ("active" | "inactive")[];
  const controlled = parseList(params.get("controlled")) as ("true" | "false")[];
  return {
    schedules: parseList(params.get("schedule")),
    formGroups: parseList(params.get("formGroup")),
    registrationTypes: parseList(params.get("regType")),
    commercialCategories: parseList(params.get("category")),
    brands: parseList(params.get("brand")),
    tags: parseList(params.get("tagId")),
    status: status.filter((s) => s === "active" || s === "inactive"),
    controlled: controlled.filter((c) => c === "true" || c === "false"),
    lowStock: params.get("lowStock") === "1",
    requiresPrescription: params.get("rx") === "1",
  };
}

function filtersToParams(filters: ProductFilters, base: URLSearchParams) {
  base.delete("brand");
  base.delete("schedule");
  base.delete("formGroup");
  base.delete("regType");
  base.delete("categoryId");
  base.delete("category");
  base.delete("tagId");
  base.delete("status");
  base.delete("controlled");
  base.delete("lowStock");
  base.delete("rx");
  if (filters.brands.length) base.set("brand", filters.brands.join(","));
  if (filters.schedules.length) base.set("schedule", filters.schedules.join(","));
  if (filters.formGroups.length) base.set("formGroup", filters.formGroups.join(","));
  if (filters.registrationTypes.length) {
    base.set("regType", filters.registrationTypes.join(","));
  }
  if (filters.commercialCategories.length) base.set("category", filters.commercialCategories.join(","));
  if (filters.tags.length) base.set("tagId", filters.tags.join(","));
  if (filters.status.length) base.set("status", filters.status.join(","));
  if (filters.controlled.length) base.set("controlled", filters.controlled.join(","));
  if (filters.lowStock) base.set("lowStock", "1");
  if (filters.requiresPrescription) base.set("rx", "1");
}

export function useProductsUrlState() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const q = searchParams.get("q") ?? "";
  const page = Math.max(1, parseInt(searchParams.get("page") ?? "1", 10) || 1);
  const sortBy = searchParams.get("sortBy") ?? "";
  const sortDir = (searchParams.get("sortDir") === "desc" ? "desc" : "asc") as SortDir;
  // Default tab is the pharmacy's own range — the reference catalog is opt-in, so an NMRA
  // import no longer decides what the Products page opens on.
  const scope: ProductScope =
    searchParams.get("scope") === "reference" ? "reference" : "mine";
  // `show`, not `view`: an old `?view=<id>` link still opens that product.
  const show = searchParams.get("show");
  const view: ProductView | null = (scope === "mine" && PRODUCT_VIEWS.find((v) => v.id === show)?.id) || null;
  const appliedFilters = useMemo(() => parseFilters(searchParams), [searchParams]);

  const replaceParams = useCallback(
    (mutate: (params: URLSearchParams) => void) => {
      const next = new URLSearchParams(searchParams.toString());
      mutate(next);
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams],
  );

  const setQ = useCallback(
    (value: string) => {
      replaceParams((p) => {
        if (value.trim()) p.set("q", value.trim());
        else p.delete("q");
        p.delete("page");
      });
    },
    [replaceParams],
  );

  const setPage = useCallback(
    (value: number) => {
      replaceParams((p) => {
        if (value <= 1) p.delete("page");
        else p.set("page", String(value));
      });
    },
    [replaceParams],
  );

  const setSort = useCallback(
    (key: string, dir: SortDir | null) => {
      replaceParams((p) => {
        if (!dir) {
          p.delete("sortBy");
          p.delete("sortDir");
        } else {
          p.set("sortBy", key);
          p.set("sortDir", dir);
        }
        p.delete("page");
      });
    },
    [replaceParams],
  );

  const setScope = useCallback(
    (value: ProductScope) => {
      replaceParams((p) => {
        if (value === "reference") p.set("scope", "reference");
        else p.delete("scope");
        p.delete("show");
        p.delete("page");
      });
    },
    [replaceParams],
  );

  const setFilters = useCallback(
    (filters: ProductFilters) => {
      replaceParams((p) => {
        filtersToParams(filters, p);
        p.delete("page");
      });
    },
    [replaceParams],
  );

  const setView = useCallback(
    (value: ProductView | null) => {
      replaceParams((p) => {
        if (value) p.set("show", value);
        else p.delete("show");
        p.delete("page");
      });
    },
    [replaceParams],
  );

  const clearFilters = useCallback(() => {
    replaceParams((p) => {
      filtersToParams(EMPTY_PRODUCT_FILTERS, p);
      p.delete("show");
      p.delete("page");
    });
  }, [replaceParams]);

  return {
    q,
    page,
    sortBy,
    sortDir,
    scope,
    view,
    appliedFilters,
    setQ,
    setPage,
    setSort,
    setScope,
    setView,
    setFilters,
    clearFilters,
    listQueryString: searchParams.toString(),
  };
}
