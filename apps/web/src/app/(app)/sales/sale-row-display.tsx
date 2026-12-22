import { StatusBadge, type BadgeVariant } from "@/components/ui";
import type { SaleDisplayStatus, SaleListRow } from "./types";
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

const DISPLAY_STATUS: Record<
  Exclude<SaleDisplayStatus, "paid">,
  { label: string; variant: BadgeVariant }
> = {
  refund_waiting: { label: "Refund waiting", variant: "warning" },
  payment_issue: { label: "Card not paid", variant: "danger" },
  not_sent: { label: "Not yet sent", variant: "warning" },
  part_refunded: { label: "Part refunded", variant: "info" },
  refunded: { label: "Refunded", variant: "muted" },
  voided: { label: "Voided", variant: "muted" },
};

/** The row's one status; an API without `displayStatus` reads it from the sale's own status. */
type StatusSource = Pick<SaleListRow, "status" | "offlineSyncState" | "displayStatus">;

export function rowDisplayStatus(row: StatusSource): SaleDisplayStatus {
  if (row.displayStatus) return row.displayStatus;
  if (row.status === "voided") return "voided";
  if (row.offlineSyncState === "held" || row.offlineSyncState === "pending_stock_posting") return "not_sent";
  if (row.status === "refunded") return "refunded";
  if (row.status === "partially_refunded") return "part_refunded";
  return "paid";
}

/**
 * The Status cell (SH1 #530): one word per sale in the theme's tag colours. Paid is a quiet
 * green dot, so the rows that need a look are the ones with a tag.
 */
export function saleDisplayStatusBadge(row: StatusSource) {
  const status = rowDisplayStatus(row);
  if (status === "paid") {
    return (
      <span className={css.paidStatus}>
        <span className={css.paidDot} aria-hidden />
        Paid
      </span>
    );
  }
  const { label, variant } = DISPLAY_STATUS[status];
  return <StatusBadge status={status} label={label} variant={variant} />;
}
