import Link from "next/link";
import { DISPLAY_LOCALE } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import css from "../inventory.module.css";

/**
 * Offline sales still pending posting (W5 #67): units sold at an offline counter that synced but
 * whose stock has not posted yet (an open stock case). They are shown beside posted stock, never
 * inside it — on hand and available stay what the ledger holds — and never as "reserved".
 */
export const PENDING_OFFLINE_TITLE =
  "Sold at an offline counter and synced, but not yet posted. Not included in on hand or available until the sale's stock case is resolved.";

export function pendingOfflineLabel(qty: number): string {
  return `${qty.toLocaleString(DISPLAY_LOCALE)} sold offline, pending posting`;
}

/** The secondary line under a quantity; nothing when nothing is pending. */
export function PendingOfflineNote({ qty }: { qty: number | null | undefined }) {
  if (!qty) return null;
  return (
    <span className={css.pendingOffline} title={PENDING_OFFLINE_TITLE}>
      {pendingOfflineLabel(qty)}
    </span>
  );
}

/**
 * The branch-level notice on the Inventory page: how much was sold offline and is still pending
 * posting, and that the figures on the page are posted stock without it.
 */
export function PendingOfflineSummary({ units, sales, canReview }: {
  units: number | null | undefined;
  sales: number | null | undefined;
  /** May open Stock cases (`inventory.resolve_stock_cases`). */
  canReview: boolean;
}) {
  if (!units) return null;
  const one = units === 1;
  return (
    <Alert variant="info">
      <strong>{units.toLocaleString(DISPLAY_LOCALE)}</strong> {one ? "unit" : "units"} sold at an offline counter
      {sales ? ` (${sales} ${sales === 1 ? "sale" : "sales"})` : ""} {one ? "is" : "are"} pending posting. The stock
      figures below are posted stock and don&apos;t include {one ? "it" : "them"} until each sale is posted.
      {canReview ? <> <Link href="/inventory/stock-cases">Review stock cases</Link></> : null}
    </Alert>
  );
}
