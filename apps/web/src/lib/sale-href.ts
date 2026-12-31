/** Where a sale opens: its panel over the Sales history list. A sale has no page of its own. */
export function saleHref(saleId: string): string {
  return `/sales?sale=${encodeURIComponent(saleId)}`;
}
