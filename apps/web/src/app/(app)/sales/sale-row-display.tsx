import type { SaleListRow } from "./types";
import { offlineSyncBadge, saleStatusBadge } from "./sync-badges";
import { saleTillLabel } from "./till-display";
import { channelLabel, formatShiftRange } from "./utils";
import css from "./sales.module.css";

/**
 * "Counter and shift" cell (UI1 Phase 5 board): the counter, or the channel when no counter
 * rang it up, then the shift — or the till when there is no shift — and whether it was sold offline.
 */
export function saleWhere(row: SaleListRow): { main: string; sub: string } {
  const main = row.register?.label ?? channelLabel(row.channel);
  const parts: string[] = [];
  if (row.shift) parts.push(`Shift ${row.shift.shiftNumber} · ${formatShiftRange(row.shift)}`);
  else {
    const till = saleTillLabel(row);
    if (till) parts.push(till);
  }
  if (row.offlineSyncState) parts.push("Sold offline");
  return { main, sub: parts.join(" · ") };
}

/** Only what needs a second look: a refund, a void, or an offline sale not yet fully posted. */
export function saleExceptionBadges(row: SaleListRow) {
  const status = row.status === "posted" ? null : saleStatusBadge(row.status);
  const sync =
    row.offlineSyncState && row.offlineSyncState !== "accepted"
      ? offlineSyncBadge(row.offlineSyncState, "list")
      : null;
  if (!status && !sync) return null;
  return (
    <span className={css.badgeRow}>
      {status}
      {sync}
    </span>
  );
}
