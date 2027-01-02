"use client";

import { useCallback, useMemo, useState } from "react";
import { productsApi } from "../api/products-api";
import type { Product, ProductPrices } from "../types";
import { changeLine, changeWords, editBody, editErrors, editForm, type EditErrors, type EditForm } from "../utils/edit-model";

/**
 * An edit in progress. What is saved is fixed when the edit starts, so a refresh behind the form
 * never overwrites what someone is typing.
 */
export function useProductEdit({
  canManage,
  onSaved,
}: {
  canManage: boolean;
  onSaved: (message: string) => void;
}) {
  const [target, setTarget] = useState<{ product: Product; prices: ProductPrices | null; saved: EditForm } | null>(null);
  const [form, setForm] = useState<EditForm | null>(null);
  const [errors, setErrors] = useState<EditErrors>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = useCallback((product: Product, prices: ProductPrices | null) => {
    const saved = editForm(product, prices);
    setTarget({ product, prices, saved });
    setForm(saved);
    setErrors({});
    setError(null);
  }, []);

  const stop = useCallback(() => {
    setTarget(null);
    setForm(null);
    setErrors({});
    setError(null);
  }, []);

  const change = useCallback((next: Partial<EditForm>) => {
    setForm((current) => (current ? { ...current, ...next } : current));
    setErrors((current) => {
      const left = { ...current };
      for (const key of Object.keys(next) as Array<keyof EditForm>) delete left[key];
      if (next.branchPrices || next.maximum !== undefined) delete left.branch;
      if (next.maximum !== undefined) delete left.price;
      return left;
    });
  }, []);

  const undo = useCallback(() => {
    if (!target) return;
    setForm(target.saved);
    setErrors({});
    setError(null);
  }, [target]);

  const words = useMemo(() => (form && target ? changeWords(form, target.saved) : []), [form, target]);

  const save = useCallback(async () => {
    if (!form || !target || saving) return;
    const problems = editErrors(form, target.saved);
    setErrors(problems);
    if (Object.keys(problems).length) {
      setError("Check the boxes marked in red. Nothing was saved.");
      return;
    }
    const { body, prices } = editBody(form, target.saved, target.product);
    setSaving(true);
    setError(null);
    try {
      if (canManage) await productsApi.update(target.product.id, { ...body, ...(prices ? { prices } : {}) });
      else if (prices) await productsApi.setPrices(target.product.id, prices);
      stop();
      onSaved(`${changeLine(words)}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the changes");
    } finally {
      setSaving(false);
    }
  }, [canManage, form, onSaved, saving, stop, target, words]);

  /** The names a person adds are saved as they are added, so the form shows them at once. */
  const refreshProduct = useCallback(async () => {
    if (!target) return;
    try {
      const { product } = await productsApi.detail(target.product.id);
      setTarget((current) =>
        current ? { ...current, product: { ...current.product, aliases: product.aliases } } : current,
      );
    } catch {
      /* The names were saved; the next open shows them. */
    }
  }, [target]);

  return { editing: target !== null, target, form, errors, error, saving, words, start, stop, change, undo, save, refreshProduct };
}

export type ProductEdit = ReturnType<typeof useProductEdit>;
