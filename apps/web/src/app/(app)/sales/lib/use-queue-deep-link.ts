"use client";

import { useCallback, useEffect, useRef, useState } from "react";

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
}: Options<T>) {
  const [selected, setSelected] = useState<T | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const pursuitId = useRef<string | null>(null);

  useEffect(() => {
    setNotice(null);
  }, [noticeScopeKey]);

  useEffect(() => {
    if (!deepId) {
      pursuitId.current = null;
      return;
    }
    if (pursuitId.current !== deepId) {
      pursuitId.current = deepId;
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
    const lastPage = Math.max(1, Math.ceil(total / pageSize));
    if (page < lastPage) {
      setPage(page + 1);
      return;
    }
    setNotice(QUEUE_DEEP_LINK_NOT_FOUND);
    clearIds();
    pursuitId.current = null;
  }, [
    clearIds,
    deepId,
    items,
    itemsPage,
    loading,
    matchRow,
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