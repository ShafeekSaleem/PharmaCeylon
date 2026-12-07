/** The quick filters above the stock list (#205 Phase 4): stock status and attention buckets in one row. */
export type StockChipId =
  | "all"
  | "low"
  | "out"
  | "near_expiry"
  | "expired"
  | "quarantined"
  | "reserved"
  | "no_batches";

const SHOW_CHIPS = new Set<string>(["near_expiry", "expired", "quarantined", "reserved", "no_batches"]);

/**
 * The chip that describes a status + "show" pair, or null when no single chip does (a link
 * arrived with `view=ok` or `show=expiry_review`): then no chip is filled and the filter banner
 * says what is applied.
 */
export function stockChipFor(view: string, show: string): StockChipId | null {
  if (view === "all" && show === "all") return "all";
  if ((view === "low" || view === "out") && show === "all") return view;
  if (view === "all" && SHOW_CHIPS.has(show)) return show as StockChipId;
  return null;
}
