import type { OfflineSaleSyncState } from "@pharmaceylon/shared";
import type { SaleStatus } from "@prisma/client";

/**
 * The one status the Sales list shows for a sale (SH1 #530). A sale can be several things at
 * once — part refunded with another refund waiting, sent from offline and still being checked —
 * and the list has room for one tag, so the most urgent wins:
 *
 * voided › payment issue › refund waiting › not sent yet › refunded › part refunded › paid.
 *
 * "Needs someone" states come before settled ones, so a row that needs a look never reads as
 * done. Voided is final and outranks everything: nothing on a voided sale is still owed.
 */
export const SALE_DISPLAY_STATUSES = [
  "paid",
  "refund_waiting",
  "payment_issue",
  "not_sent",
  "part_refunded",
  "refunded",
  "voided",
] as const;

export type SaleDisplayStatus = (typeof SALE_DISPLAY_STATUSES)[number];

export type SaleDisplayStatusInput = {
  status: SaleStatus;
  offlineSyncState: OfflineSaleSyncState | null;
  /** A refund was prepared for this sale and hasn't been paid out or cancelled. */
  refundWaiting: boolean;
  /** A card payment taken for this sale while offline is held for a manager. */
  paymentIssue: boolean;
};

export function saleDisplayStatus(
  sale: SaleDisplayStatusInput,
): SaleDisplayStatus {
  if (sale.status === "voided") return "voided";
  if (sale.paymentIssue) return "payment_issue";
  if (sale.refundWaiting) return "refund_waiting";
  if (
    sale.offlineSyncState === "held" ||
    sale.offlineSyncState === "pending_stock_posting"
  ) {
    return "not_sent";
  }
  if (sale.status === "refunded") return "refunded";
  if (sale.status === "partially_refunded") return "part_refunded";
  return "paid";
}

/** The Sales page tabs other than "Needs a look", which lists work records rather than sales. */
export const SALE_HISTORY_VIEWS = [
  "all",
  "refunds",
  "voided",
  "offline",
] as const;
export type SaleHistoryView = (typeof SALE_HISTORY_VIEWS)[number];
