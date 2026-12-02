"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api-error";
import { isSalesQueueForbidden } from "../components/sales-queue-access";

export const QUEUE_DEEP_LINK_NOT_FOUND =
  "This item isn't in the list. It may already be resolved.";

type Options<T> = {
  deepId: string | null;
  clearIds: () => void;
  items: T[];
  total: number;
  page: number;
  setPage: (page: number) => void;
  /** Page number the current `items` row set was fetched for (from the API response). */
  itemsPage: number;
  pageSize: number;
  loading: boolean;
  matchRow: (row: T, id: string) => boolean;
  /** Branch or filter key; when it changes, any deep-link notice is cleared. */
  noticeScopeKey?: string;
  /** Loads one queue row when paging did not find the deep-linked id. */
  fetchById?: (id: string) => Promise<T>;
  onFetchForbidden?: () => void;
  onFetchError?: (message: string) => void;
};

/** Pages through the queue for a Daily-work deep link until the row is found or pages are exhausted. */
export function useQueueDeepLink<T>({
  deepId,
  clearIds,
  items,
  total,
  page,
  setPage,
  itemsPage,
  pageSize,
  loading,
  matchRow,
  noticeScopeKey = "",
  fetchById,
  onFetchForbidden,
  onFetchError,
}: Options<T>) {
  const [selected, setSelected] = useState<T | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const pursuitId = useRef<string | null>(null);
  const byIdGen = useRef(0);

  useEffect(() => {
    setNotice(null);
  }, [noticeScopeKey]);

  useEffect(() => {
    if (!deepId) {
      pursuitId.current = null;
      byIdGen.current += 1;
      return;
    }
    if (pursuitId.current !== deepId) {
      pursuitId.current = deepId;
      byIdGen.current += 1;
      setNotice(null);
      setSelected(null);
      if (page !== 1) setPage(1);
    }
  }, [deepId, page, setPage]);

  useEffect(() => {
    if (!deepId || loading || pursuitId.current !== deepId) return;
    if (itemsPage !== page) return;
    if (items.length === 0 && total > 0) return;
    const row = items.find((item) => matchRow(item, deepId));
    if (row) {
      setSelected(row);
      setNotice(null);
      pursuitId.current = null;
      return;
    }

    const finishNotFound = () => {
      setNotice(QUEUE_DEEP_LINK_NOT_FOUND);
      clearIds();
      pursuitId.current = null;
    };

    const lastPage = Math.max(1, Math.ceil(total / pageSize));
    const shouldTryById = fetchById && page === 1;
    const exhaustedList = page >= lastPage;

    if (!shouldTryById && !exhaustedList) {
      setPage(page + 1);
      return;
    }

    if (!fetchById) {
      finishNotFound();
      return;
    }

    const targetId = deepId;
    const generation = ++byIdGen.current;
    let cancelled = false;

    void (async () => {
      try {
        const fetched = await fetchById(targetId);
        if (
          cancelled ||
          pursuitId.current !== targetId ||
          byIdGen.current !== generation
        ) {
          return;
        }
        setSelected(fetched);
        setNotice(null);
        pursuitId.current = null;
      } catch (err) {
        if (
          cancelled ||
          pursuitId.current !== targetId ||
          byIdGen.current !== generation
        ) {
          return;
        }
        if (err instanceof ApiError && (err.status === 404 || err.status === 400)) {
          finishNotFound();
          return;
        }
        if (isSalesQueueForbidden(err)) {
          onFetchForbidden?.();
          clearIds();
          pursuitId.current = null;
          return;
        }
        onFetchError?.("Couldn't load that item");
        clearIds();
        pursuitId.current = null;
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    clearIds,
    deepId,
    fetchById,
    items,
    itemsPage,
    loading,
    matchRow,
    onFetchError,
    onFetchForbidden,
    page,
    pageSize,
    setPage,
    total,
  ]);

  const closeDrawer = () => {
    setSelected(null);
    if (deepId) clearIds();
  };

  const dismissNotice = useCallback(() => setNotice(null), []);

  return { selected, setSelected, notice, closeDrawer, dismissNotice };
}