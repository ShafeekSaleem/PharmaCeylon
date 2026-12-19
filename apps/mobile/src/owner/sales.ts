import type { SaleDetail, SaleHit, SaleSearch } from "../api/sales-lookup";
import { formatMoney } from "../ui/format";

/** Phone plan Phase 3 item 4: how "Sales lookup" reads and what a search looks for. */

const PHONE_LIKE = /^[+\d][\d\s()-]*$/;

/**
 * What was typed, as a search: seven or more digits and nothing but phone punctuation is a
 * customer phone; anything else is (part of) an invoice number. Null when too short to send.
 */
export function saleSearchOf(typed: string): SaleSearch | null {
  const text = typed.trim();
  const digits = text.replace(/\D/g, "");
  if (PHONE_LIKE.test(text) && digits.length >= 7) return { by: "phone", text: digits };
  if (text.replace(/\s+/g, "").length >= 3) return { by: "invoice", text };
  return null;
}

export function searchHint(search: SaleSearch | null, typed: string): string | null {
  if (!typed.trim()) return "Type an invoice number, or a customer's phone number.";
  if (!search) return "Type at least 3 characters of the invoice number.";
  return search.by === "phone" ? "Looking for this customer's sales." : null;
}

function money(value: string): string {
  return formatMoney(Number(value));
}

/** "18 Dec, 14:05 · Kandy · Nimal". */
export function hitLine(hit: SaleHit): string {
  const when = new Date(hit.soldAt).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
  return [when, hit.branch.name, hit.sellerName].join(" · ");
}

export function hitAmount(hit: SaleHit): string {
  return money(hit.grandTotal);
}

const STATUS_WORDS: Record<string, string> = {
  posted: "Paid",
  partially_refunded: "Part refunded",
  refunded: "Refunded",
  voided: "Voided",
};

export function statusWord(status: string): string {
  return STATUS_WORDS[status] ?? status;
}

/** "Panadol × 2 · LKR 120.00". */
export function itemLine(item: SaleDetail["items"][number]): string {
  return `${item.product.name} × ${item.qty} · ${money(item.lineTotal)}`;
}

const METHOD_WORDS: Record<string, string> = {
  cash: "Cash",
  card: "Card",
  mobile_wallet: "Mobile wallet",
  credit: "On account",
  loyalty_points: "Points",
};

/** "Cash LKR 500.00", refunds shown as money back. */
export function paymentLine(payment: SaleDetail["payments"][number]): string {
  const amount = Number(payment.amount);
  const method = METHOD_WORDS[payment.method] ?? payment.method;
  return amount < 0
    ? `${method} refunded ${formatMoney(-amount)}`
    : `${method} ${formatMoney(amount)}`;
}
