/**
 * UI1 #205 Phase 4, Inventory "Request transfer": a branch that is short asks another branch for
 * a product. The branch asked answers by sending a normal transfer (it picks the batches; the
 * transfer then goes through its own approval and counter dispatch) or declines with a reason.
 * The asking branch may cancel while the request is open. Nothing moves or is reserved by a
 * request itself.
 */

export const STOCK_REQUEST_STATUSES = ["open", "sent", "declined", "cancelled"] as const;
export type StockRequestStatus = (typeof STOCK_REQUEST_STATUSES)[number];

/** Upper bound on units in one request: a typo guard, not a business rule. */
export const STOCK_REQUEST_MAX_QTY = 100_000;
/** Note and decline reason length, matching the database columns. */
export const STOCK_REQUEST_TEXT_MAX = 500;

/** `in`: requests this branch made (stock would come in). `out`: requests made of this branch. */
export type StockRequestDirection = "in" | "out";

export type StockRequestView = {
  id: string;
  status: StockRequestStatus;
  qty: number;
  /** Date only (YYYY-MM-DD), or null when the asker gave none. */
  neededBy: string | null;
  note: string | null;
  requestedAt: string;
  decidedAt: string | null;
  declineReason: string | null;
  product: { id: string; sku: string; name: string };
  fromBranch: { id: string; name: string };
  toBranch: { id: string; name: string };
  requester: { id: string; fullName: string };
  decider: { id: string; fullName: string } | null;
  /** The transfer that answered it, once sent. */
  transfer: { id: string; transferNumber: string; status: string } | null;
};

export type CreateStockRequestInput = {
  /** The branch asked to send. The asking branch is the caller's current branch. */
  fromBranchId: string;
  productId: string;
  qty: number;
  neededBy?: string | null;
  note?: string | null;
};

/** Plain words for a request's state, from the asking branch's side or the branch asked. */
export function stockRequestStatusLabel(
  request: Pick<StockRequestView, "status" | "fromBranch" | "toBranch" | "transfer">,
  direction: StockRequestDirection,
): string {
  switch (request.status) {
    case "open":
      return direction === "in" ? `Waiting for ${request.fromBranch.name}` : "Waiting for you";
    case "sent":
      return request.transfer ? `Sent as ${request.transfer.transferNumber}` : "Sent";
    case "declined":
      return direction === "in" ? `${request.fromBranch.name} declined` : "Declined";
    case "cancelled":
      return direction === "in" ? "Cancelled" : `${request.toBranch.name} cancelled`;
  }
}

/**
 * Whether a short row should lead with "Request transfer": another branch has some to spare and
 * the user may request. Out of stock always qualifies; a low row qualifies when the best other
 * branch could cover at least one unit.
 */
export function shouldOfferStockRequest(input: {
  stockStatus: string;
  otherBranchesAvailable: ReadonlyArray<number>;
  canRequest: boolean;
}): boolean {
  if (!input.canRequest) return false;
  if (input.stockStatus !== "out" && input.stockStatus !== "low") return false;
  return input.otherBranchesAvailable.some((qty) => qty > 0);
}
