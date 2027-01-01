"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiJson } from "@/lib/auth-client";
import { directoryParams, type CustomerFilters } from "../export-customers";
import {
  PAGE_SIZE,
  type CustomerListItem,
  type CustomerListResponse,
  type CustomerProfile,
} from "../types";

/** One page of the directory. Keep `panel` and `sort` the same objects between renders. */
export function useCustomersList(filters: CustomerFilters & { page: number }) {
  const [rows, setRows] = useState<CustomerListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [owing, setOwing] = useState<{ count: number; total: string } | null>(null);
  const [views, setViews] = useState<CustomerListResponse["views"]>(undefined);
  const [refillDue, setRefillDue] = useState<CustomerListResponse["refillDue"]>(undefined);
  /** Every customer there is, from the last answer with no search or filter on. */
  const [everyone, setEveryone] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** Only the newest request may fill the list, whatever order the answers come back in. */
  const latest = useRef(0);

  const { q, status, page, panel, sort } = filters;
  const reload = useCallback(async () => {
    const request = ++latest.current;
    setLoading(true);
    setError(null);
    try {
      const params = directoryParams({ q, status, panel, sort });
      params.set("page", String(page));
      params.set("pageSize", String(PAGE_SIZE));
      const res = await apiJson<CustomerListResponse>(`/customers/directory?${params.toString()}`);
      if (request !== latest.current) return;
      setRows(res.items);
      setTotal(res.total);
      setViews(res.views);
      setRefillDue(res.refillDue);
      if (!q.trim() && !Object.values(panel).some(Boolean)) setEveryone(res.views?.all ?? (status === "all" ? res.total : null));
      setOwing(
        res.owesCount === undefined ? null : { count: res.owesCount, total: res.owesTotal ?? "0.00" },
      );
    } catch (err) {
      if (request !== latest.current) return;
      setError(err instanceof Error ? err.message : "Failed to load customers");
      setRows([]);
      setTotal(0);
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }, [q, status, page, panel, sort]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { rows, total, owing, views, refillDue, everyone, loading, error, reload };
}

/** Loads the record behind a customer's page. `null` id loads nothing. */
export function useCustomerProfile(customerId: string | null) {
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const request = ++latest.current;
    if (!customerId) {
      setProfile(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const next = await apiJson<CustomerProfile>(`/customers/${customerId}/profile`);
      if (request === latest.current) setProfile(next);
    } catch (err) {
      if (request !== latest.current) return;
      setError(err instanceof Error ? err.message : "Failed to load customer");
      setProfile(null);
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }, [customerId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { profile, loading, error, reload };
}
