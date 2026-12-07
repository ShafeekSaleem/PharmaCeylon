import { DISPLAY_LOCALE, shouldOfferStockRequest } from "@pharmaceylon/shared";
import type { StockRow, StockStatus } from "./types";

/**
 * What one row of the Inventory list says (#205 Phase 4). Pure, so the wording is tested once
 * here and the table only lays it out.
 */

/** Measures written in capitals on purpose; they keep their case and take no plural. */
const MEASURES = new Set(["IU", "ML", "MG", "MCG", "G", "KG", "L", "CM", "M"]);

/** "TAB" → "tabs", "Bottle" → "bottle" for one, "mL" and "IU" unchanged. Same rule as the counter. */
export function unitWord(unit: string | null | undefined, count = 2): string {
  const raw = unit?.trim() || "unit";
  const plainWord = /^[A-Z]+$/.test(raw) || /^[A-Z]?[a-z]+$/.test(raw);
  const word = plainWord && !MEASURES.has(raw) ? raw.toLowerCase() : raw;
  if (count === 1 || !/^[a-z]+$/.test(word) || word.endsWith("s")) return word;
  return /(x|ch|sh)$/i.test(word) ? `${word}es` : `${word}s`;
}

/** "Capsule 150 mg · Rx": what it is, then how it may be sold. */
export function productSubline(product: StockRow["product"]): string {
  const form = [product.dosageForm, product.strength].filter(Boolean).join(" ").trim();
  const what = form || product.packLabel?.trim() || product.genericName?.trim() || "";
  const kind = product.isControlled ? "Controlled" : product.requiresPrescription ? "Rx" : "OTC";
  return what ? `${what} · ${kind}` : kind;
}

/** Sellable units against the reorder level, as a bar width in percent: full at the reorder level or above, a sliver when out. */
export function levelPercent(available: number, reorderLevel: number): number {
  if (available <= 0) return 4;
  if (reorderLevel <= 0) return 100;
  return Math.max(4, Math.min(100, Math.round((available / reorderLevel) * 100)));
}

/** "Reorder at 50 · 22 on hand": on hand only when it differs from what can be sold. */
export function levelLine(row: StockRow): string {
  const reorder = `Reorder at ${row.product.reorderLevel.toLocaleString(DISPLAY_LOCALE)}`;
  return row.qtyOnHand !== row.availableQty
    ? `${reorder} · ${row.qtyOnHand.toLocaleString(DISPLAY_LOCALE)} on hand`
    : reorder;
}

/** Units on the shelf that cannot be sold, and why: "6 quarantined · 10 reserved". */
export function heldLine(row: StockRow): string | null {
  const parts: string[] = [];
  if (row.quarantinedQty > 0) parts.push(`${row.quarantinedQty.toLocaleString(DISPLAY_LOCALE)} quarantined`);
  if (row.reservedQty > 0) parts.push(`${row.reservedQty.toLocaleString(DISPLAY_LOCALE)} reserved`);
  if (row.expiredQty > 0) parts.push(`${row.expiredQty.toLocaleString(DISPLAY_LOCALE)} expired`);
  return parts.length > 0 ? parts.join(" · ") : null;
}

export type ExpiryTone = "late" | "soon" | "plain";

/** The nearest-expiry cell: an expired batch first, then the next in-date expiry. */
export function expiryCell(row: StockRow): { text: string; tone: ExpiryTone; batches: string | null } {
  const batches =
    row.batchCount > 0 ? `${row.batchCount} ${row.batchCount === 1 ? "batch" : "batches"}` : null;
  if (row.batchCount === 0) return { text: "No batches here", tone: "plain", batches };
  if (row.expiredBatchCount > 0) {
    return {
      text: row.expiredBatchCount === 1 ? "Expired batch" : `${row.expiredBatchCount} expired batches`,
      tone: "late",
      batches,
    };
  }
  if (!row.nextExpiry) return { text: "No sellable batch", tone: "plain", batches };
  const date = new Date(`${row.nextExpiry}T00:00:00`);
  if (row.nearExpiryBatchCount > 0) {
    return {
      text: date.toLocaleDateString(DISPLAY_LOCALE, { day: "numeric", month: "short", year: "numeric" }),
      tone: "soon",
      batches,
    };
  }
  return {
    text: date.toLocaleDateString(DISPLAY_LOCALE, { month: "short", year: "numeric" }),
    tone: "plain",
    batches,
  };
}

/**
 * The branch with the most to sell, then its units and how many others have some:
 * { name: "Colombo — Main", detail: "153 · +2 more" }, or "None in stock" with no detail.
 */
export function otherBranchesCell(row: StockRow): { name: string; detail: string | null } {
  const others = row.otherBranches ?? [];
  if (others.length === 0) return { name: "None in stock", detail: null };
  const qty = others[0]!.available.toLocaleString(DISPLAY_LOCALE);
  return {
    name: others[0]!.name,
    detail: others.length > 1 ? `${qty} · +${others.length - 1} more` : qty,
  };
}

export type NextStep =
  | { label: string; href: string }
  /** "Request transfer": opens the request form on this page. */
  | { label: string; request: true }
  /** Already asked another branch: says who, and offers nothing twice. */
  | { label: string; asked: true };

/**
 * The one thing to do about a row. An expired batch on the shelf comes first; then a short shelf
 * another branch can help with is requested from it (or says who was already asked); otherwise a
 * short shelf is ordered (where the user may order); otherwise the batches are the next place to look.
 */
export function nextStep(
  row: StockRow,
  opts: { canOrder: boolean; canRequest?: boolean; askedBranch?: string | null },
): NextStep | null {
  const id = encodeURIComponent(row.productId);
  if (row.expiredBatchCount > 0) {
    return { label: "Review expired", href: `/inventory/batches?productId=${id}&expired=1` };
  }
  if (opts.askedBranch) {
    return { label: `Asked ${opts.askedBranch.split(/\s+[—-]\s+/)[0]}`, asked: true };
  }
  if (
    shouldOfferStockRequest({
      stockStatus: row.stockStatus,
      otherBranchesAvailable: (row.otherBranches ?? []).map((b) => b.available),
      canRequest: !!opts.canRequest,
    })
  ) {
    return { label: "Request transfer", request: true };
  }
  const short: StockStatus[] = ["low", "out"];
  if (short.includes(row.stockStatus) && opts.canOrder) {
    return { label: "Add to order", href: `/purchasing?productId=${id}&action=create-po` };
  }
  if (row.batchCount > 0) {
    return { label: "View batches", href: `/inventory/batches?productId=${id}` };
  }
  return null;
}
