"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchSaleDetail } from "../services/sales-api";
import type { SaleDetail } from "../types";

export function useSaleDetail(id: string | undefined) {
  const [data, setData] = useState<SaleDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Bumped after a refund is prepared, approved or cancelled, so the status re-reads.
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchSaleDetail(id)
      .then((sale) => {
        if (!cancelled) setData(sale);
      })
      .catch((err) => {
        if (cancelled) return;
        setData(null);
        setError(err instanceof Error ? err.message : "Failed to load the sale");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id, version]);

  return { data, loading, error, reload };
}
