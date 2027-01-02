import type { StockListResponse, StockListRow } from "../api/stock";

/**
 * Phone plan Phase 3 item 7, offline stock: the browsing pages of the Stock list (no search, the
 * first few pages of each chip) are kept in the phone's encrypted offline copy. With no signal,
 * a search looks through those kept rows on the phone instead of showing an error.
 */

/** Pages of each chip kept for offline (30 products a page). */
export const STOCK_PAGES_KEPT = 5;

/** Whether a Stock query is one of the kept browsing pages, or the chip counts. */
export function isKeptStockKey(key: readonly unknown[]): boolean {
  if (key[0] !== "stock") return false;
  if (key[1] === "counts") return true;
  return (
    key[1] === "list" &&
    key[4] === "" &&
    typeof key[5] === "number" &&
    key[5] >= 0 &&
    key[5] < STOCK_PAGES_KEPT
  );
}

/** Kept rows whose name, generic, brand, strength, SKU or barcode holds every word typed. */
export function keptMatches(
  pages: readonly (StockListResponse | undefined)[],
  typed: string,
): StockListRow[] {
  const words = typed.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const seen = new Set<string>();
  const matches: StockListRow[] = [];
  for (const page of pages) {
    for (const row of page?.items ?? []) {
      if (seen.has(row.productId)) continue;
      const product = row.product;
      const text = [
        product.name,
        product.genericName,
        product.brandName,
        product.strength,
        product.sku,
        product.barcode,
        ...(product.barcodes ?? []),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (words.every((word) => text.includes(word))) {
        seen.add(row.productId);
        matches.push(row);
      }
    }
  }
  return matches.sort((a, b) => a.product.name.localeCompare(b.product.name));
}
