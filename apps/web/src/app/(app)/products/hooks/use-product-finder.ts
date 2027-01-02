"use client";

import { useEffect, useRef, useState } from "react";
import { productsApi } from "../api/products-api";
import type { Product } from "../types";
import { looksLikeBarcode } from "../utils/product-words";

const WAIT_MS = 250;
export type Found = {
  /** What was searched, so an old answer is never shown against new words. */
  q: string;
  mine: Product[];
  mineTotal: number;
  register: Product[];
  registerTotal: number;
  /** The text is a code nothing has, sold here or on the register. */
  newCode: string | null;
};

/** Searches the shop's products and the register together while someone types or scans. */
export function useProductFinder(text: string) {
  const [found, setFound] = useState<Found | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const turn = useRef(0);

  useEffect(() => {
    const q = text.trim();
    const mine = ++turn.current;
    setError(null);
    if (q.length < 2) {
      setFound(null);
      setSearching(false);
      return;
    }
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const code = looksLikeBarcode(q);
        const [sold, register, lookup] = await Promise.all([
          productsApi.find(q, "RANGED", 5),
          productsApi.find(q, "REFERENCE", 3),
          code ? productsApi.lookup(q) : null,
        ]);
        if (turn.current !== mine) return;
        setFound({
          q,
          mine: sold.items,
          mineTotal: sold.total,
          register: register.items,
          registerTotal: register.total,
          newCode: lookup && !lookup.match && sold.total === 0 && register.total === 0 ? lookup.code : null,
        });
      } catch (err) {
        if (turn.current === mine) setError(err instanceof Error ? err.message : "Couldn't search");
      } finally {
        if (turn.current === mine) setSearching(false);
      }
    }, WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [text]);

  return { found, searching, error };
}
