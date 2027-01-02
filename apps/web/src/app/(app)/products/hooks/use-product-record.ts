"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/use-auth";
import { productsApi } from "../api/products-api";
import type { PriceChange, ProductDetail, ProductPrices } from "../types";

/** One product with its prices, for the panel over the list and for its own page. */
export function useProductRecord(productId: string) {
  const { branchId } = useAuth();
  const [detail, setDetail] = useState<ProductDetail | null>(null);
  const [prices, setPrices] = useState<ProductPrices | null>(null);
  const [changes, setChanges] = useState<PriceChange[]>([]);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const turn = ++latest.current;
    setError(null);
    try {
      const [nextDetail, nextPrices, nextChanges] = await Promise.all([
        productsApi.detail(productId),
        productsApi.prices(productId),
        // The history only adds to Activity; without it the rest still opens.
        productsApi.priceHistory(productId).catch(() => [] as PriceChange[]),
      ]);
      if (turn !== latest.current) return;
      setDetail(nextDetail);
      setPrices(nextPrices);
      setChanges(nextChanges);
    } catch (err) {
      if (turn === latest.current) setError(err instanceof Error ? err.message : "Couldn't load this product");
    }
  }, [productId]);

  useEffect(() => {
    setDetail(null);
    setPrices(null);
    void reload();
    return () => {
      latest.current += 1;
    };
  }, [reload, branchId]);

  return { detail, prices, changes, error, reload, branchId };
}
