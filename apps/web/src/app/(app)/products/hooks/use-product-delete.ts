"use client";

import { useCallback, useState } from "react";
import { productsApi } from "../api/products-api";
import type { Product } from "../types";

/** Deleting asks first, and keeps the question open with the reason when the API refuses. */
export function useProductDelete(onDeleted: () => void) {
  const [target, setTarget] = useState<Pick<Product, "id" | "name" | "sku"> | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ask = useCallback((product: Pick<Product, "id" | "name" | "sku">) => {
    setError(null);
    setTarget(product);
  }, []);
  const cancel = useCallback(() => setTarget(null), []);

  const confirm = useCallback(async () => {
    if (!target) return;
    setDeleting(true);
    setError(null);
    try {
      await productsApi.remove(target.id);
      setTarget(null);
      onDeleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't delete this product");
    } finally {
      setDeleting(false);
    }
  }, [onDeleted, target]);

  return { target, deleting, error, ask, cancel, confirm };
}
