"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Alert } from "@/components/alert";
import { ActionButton } from "@/components/ui";
import { apiJson } from "@/lib/auth-client";
import { randomUuid } from "@/lib/idempotency";
import type { Product, ProductList } from "../../types";
import type { StockDraftView } from "./stock-draft-editor";
import css from "./stock-draft.module.css";

type EntryRow = {
  key: string;
  productId: string;
  name: string;
  categoryName: string | null;
  batchNo: string;
  /** yyyy-mm-dd, or empty for no expiry date. */
  expiry: string;
  qty: string;
  cost: string;
  price: string;
};

/** A whole number of units above zero, or NaN. */
const units = (raw: string) => (/^\d{1,9}$/.test(raw.trim()) && Number(raw) > 0 ? Number(raw) : NaN);
/** A price of 0 or more with at most two decimals, or NaN. An empty box is never 0. */
const price = (raw: string) => (/^\d{1,9}(\.\d{1,2})?$/.test(raw.trim()) ? Number(raw) : NaN);

/** What is wrong with a row, or null when it can be staged. */
export function rowProblem(row: EntryRow): string | null {
  if (!row.batchNo.trim()) return "a batch number";
  if (!Number.isFinite(units(row.qty))) return "a whole quantity above 0";
  if (!Number.isFinite(price(row.cost))) return "a cost price (0 or more)";
  if (!Number.isFinite(price(row.price))) return "a selling price (0 or more)";
  return null;
}

/** The staged rows the API takes, numbered from 1 in the order entered. */
export function toStagedRows(rows: EntryRow[]) {
  return rows.map((row, index) => ({
    rowNumber: index + 1,
    productId: row.productId,
    name: row.name,
    categoryName: row.categoryName,
    qty: units(row.qty),
    costPrice: price(row.cost),
    sellingPrice: price(row.price),
    batchNo: row.batchNo.trim(),
    expiryDate: row.expiry ? `${row.expiry}T00:00:00.000Z` : null,
  }));
}

/**
 * W5 #67 / D-W2 "by entry": opening stock typed in on the web, with no file. Saving stages it as a
 * draft with no stock effect; it is reviewed like an imported draft and posted at the counter, in
 * one action or by category. A product the pharmacy doesn't sell yet is added to its products first.
 */
export function ManualStockEntry({
  branchId,
  onCreated,
  onCancel,
}: {
  branchId: string;
  onCreated: (importId: string) => void;
  onCancel: () => void;
}) {
  const [label, setLabel] = useState("");
  const [rows, setRows] = useState<EntryRow[]>([]);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Product[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One Idempotency-Key per draft as entered: saving it again after a lost reply returns the
  // first draft instead of staging a second; changing the rows starts a new key.
  const keyFor = useRef<{ body: string; key: string } | null>(null);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setFound([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ q: term, take: "8", skip: "0", rangeStatus: "RANGED" });
      apiJson<ProductList>(`/products?${params}`, { headers: { "x-branch-id": branchId } })
        .then((list) => {
          if (!cancelled) setFound(list.items);
        })
        .catch(() => {
          if (!cancelled) setFound([]);
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [q, branchId]);

  function add(product: Product) {
    setRows((current) => [
      ...current,
      {
        key: `${product.id}:${Date.now()}:${current.length}`,
        productId: product.id,
        name: product.name,
        categoryName: product.categories?.[0]?.name ?? null,
        batchNo: "",
        expiry: "",
        qty: "",
        cost: "",
        price: product.startingPrice ?? "",
      },
    ]);
    setQ("");
    setFound([]);
  }

  function edit(key: string, patch: Partial<EntryRow>) {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  }

  const problems = rows.map(rowProblem);
  const duplicate = new Set<string>();
  const seen = new Set<string>();
  for (const row of rows) {
    const k = `${row.productId}:${row.batchNo.trim()}`;
    if (row.batchNo.trim() && seen.has(k)) duplicate.add(k);
    seen.add(k);
  }
  const ready = rows.length > 0 && problems.every((p) => p === null) && duplicate.size === 0;

  async function save() {
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      const body = JSON.stringify({ label: label.trim() || undefined, rows: toStagedRows(rows) });
      if (keyFor.current?.body !== body) keyFor.current = { body, key: `manual-stock-${randomUuid()}` };
      const view = await apiJson<StockDraftView>("/products/import/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-branch-id": branchId, "Idempotency-Key": keyFor.current.key },
        body,
      });
      onCreated(view.importId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn't save the opening-stock draft.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={css.panel} aria-label="Enter opening stock by hand">
      <h3>Enter opening stock by hand</h3>
      <p>
        Saving stages a draft: nothing is added to stock until it is posted at the counter. Can&apos;t find a product?{" "}
        <Link href="/products">Add it to your products</Link> first, then search again.
      </p>
      <label>
        Draft name{" "}
        <input value={label} maxLength={120} placeholder="Opening stock entered by hand"
          onChange={(e) => setLabel(e.target.value)} />
      </label>
      <label>
        Add a product{" "}
        <input value={q} aria-label="Search your products" placeholder="Name, SKU or barcode"
          onChange={(e) => setQ(e.target.value)} />
      </label>
      {found.length ? (
        <ul aria-label="Matching products">
          {found.map((product) => (
            <li key={product.id}>
              <button type="button" onClick={() => add(product)}>
                {product.name} · {product.sku}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {rows.length ? (
        <div className={css.scroll}>
        <table>
          <thead>
            <tr>
              <th>Product</th>
              <th>Batch</th>
              <th>Expiry</th>
              <th>Quantity</th>
              <th>Cost</th>
              <th>Selling price</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={row.key}>
                <td>
                  {row.name}
                  {problems[index] ? <small className={css.problem}> Needs {problems[index]}</small> : null}
                  {duplicate.has(`${row.productId}:${row.batchNo.trim()}`) ? (
                    <small className={css.problem}> Same batch twice</small>
                  ) : null}
                </td>
                <td>
                  <input aria-label={`Batch for ${row.name}`} value={row.batchNo} maxLength={200}
                    onChange={(e) => edit(row.key, { batchNo: e.target.value })} />
                </td>
                <td>
                  <input type="date" aria-label={`Expiry for ${row.name}`} value={row.expiry}
                    onChange={(e) => edit(row.key, { expiry: e.target.value })} />
                </td>
                <td>
                  <input inputMode="numeric" aria-label={`Quantity for ${row.name}`} value={row.qty}
                    onChange={(e) => edit(row.key, { qty: e.target.value })} />
                </td>
                <td>
                  <input inputMode="decimal" aria-label={`Cost for ${row.name}`} value={row.cost}
                    onChange={(e) => edit(row.key, { cost: e.target.value })} />
                </td>
                <td>
                  <input inputMode="decimal" aria-label={`Selling price for ${row.name}`} value={row.price}
                    onChange={(e) => edit(row.key, { price: e.target.value })} />
                </td>
                <td>
                  <button type="button" aria-label={`Remove ${row.name}`}
                    onClick={() => setRows((current) => current.filter((r) => r.key !== row.key))}>
                    Remove
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      ) : (
        <p>Search for a product to add its first row.</p>
      )}
      {error ? <Alert variant="error">{error}</Alert> : null}
      <div className={css.actions}>
        <ActionButton variant="secondary" onClick={onCancel} disabled={busy}>
          Cancel
        </ActionButton>
        <ActionButton onClick={() => void save()} disabled={!ready || busy}>
          {busy ? "Saving…" : `Save draft${rows.length ? ` (${rows.length} row${rows.length === 1 ? "" : "s"})` : ""}`}
        </ActionButton>
      </div>
    </section>
  );
}
