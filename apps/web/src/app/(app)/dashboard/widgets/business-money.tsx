/** Helpers for the money figures on All branches (the card itself is Money today, Dec 20). */

/** Today's gross margin across every branch, from the margin report's own sales (redesign, Dec 2026). */
export type BusinessMargin = { pct: number | null; grossProfit: number; revenue: number };

/** Adds up margin report rows: gross profit, the sales it was made on and the margin between them. */
export function marginTotals(
  items: ReadonlyArray<{ revenue: string | number; margin: string | number }>,
): BusinessMargin {
  const revenue = items.reduce((n, row) => n + Number(row.revenue), 0);
  const grossProfit = items.reduce((n, row) => n + Number(row.margin), 0);
  return { pct: revenue !== 0 ? (grossProfit / revenue) * 100 : null, grossProfit, revenue };
}

/** How a way to pay reads on the card: "bank_transfer" becomes "Bank Transfer". */
export function paymentMethodLabel(method: string): string {
  return method.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
