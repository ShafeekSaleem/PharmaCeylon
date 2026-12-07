export type TransferStatus =
  | "requested"
  | "approved"
  | "in_transit"
  | "partially_received"
  | "received"
  | "rejected"
  | "cancelled";

export type TransferStatusFilter =
  | "all"
  | "requested"
  | "approved"
  | "in_transit"
  | "partially_received"
  | "received"
  | "overdue"
  | "cancelled"
  | "rejected";

export type SummaryPeriod =
  | "this_month"
  | "last_month"
  | "last_7_days"
  | "last_30_days"
  | "this_quarter"
  | "this_year";

export type TransferBranchRef = {
  id: string;
  code: string;
  name: string;
};

export type TransferUserRef = {
  id: string;
  fullName: string;
};

export type TransferItem = {
  id: string;
  productId: string;
  batchId: string | null;
  qty: number;
  receivedQty: number;
  /** Units a manager closed short (P6 #52 decision 2). */
  closedQty?: number;
  product: { id: string; sku: string; name: string };
  batch?: { id: string; batchNo: string } | null;
};

export type TransferListItem = {
  id: string;
  transferNumber: string;
  status: TransferStatus;
  fromBranchId: string;
  toBranchId: string;
  notes: string | null;
  expectedOn: string | null;
  requestedBy: string;
  approvedBy: string | null;
  receivedBy: string | null;
  createdAt: string;
  updatedAt: string;
  fromBranch: TransferBranchRef;
  toBranch: TransferBranchRef;
  requester: TransferUserRef;
  approver: TransferUserRef | null;
  receiver: TransferUserRef | null;
  items: TransferItem[];
  /** Set when another branch's request ("Request transfer") started this transfer. */
  stockRequest?: { id: string; requestedAt: string; requester: TransferUserRef } | null;
  totalQty?: number;
  dispatchedQty?: number;
  receivedQty?: number;
  receivedPercent?: number;
  /** Dispatched but not yet booked in at the destination. */
  inTransitQty?: number;
  approvalVersion?: number;
  /** The approval dispatch is pinned to; null until approved (or when approval is waived). */
  executionApprovalId?: string | null;
  approvedVersion?: number | null;
  approvalRevoked?: boolean;
  /** Approved with no approval step because the tenant doesn't require transfer approval. */
  approvalWaived?: boolean;
  /** The exact content an approver confirms; only for the source branch while undecided. */
  approvalReview?: { expectedVersion: number; expectedDigest: string } | null;
  approvedAt?: string | null;
  dispatchedAt?: string | null;
  receivedAt?: string | null;
  dispatcher?: TransferUserRef | null;
  /** P6 #52 decision 2: what was still on the way, closed by a manager. */
  closedQty?: number;
  shortClosedAt?: string | null;
  shortCloseReason?: "never_left_source" | "lost_in_transit" | null;
  shortCloseNote?: string | null;
};

export type CreateTransferLine = {
  key: string;
  productId: string;
  batchId: string;
  qty: string;
};

export type CreateTransferLinePayload = {
  productId: string;
  batchId: string;
  qty: number;
};

export type ReceiveTransferLineForm = {
  transferItemId: string;
  qty: string;
  max: number;
};

export const PAGE_SIZE = 10;

export const WRITE_ROLES = new Set(["owner", "manager", "inventory_clerk"]);
export const APPROVE_ROLES = new Set(["owner", "manager"]);
export const CANCEL_ROLES = new Set(["owner", "manager", "inventory_clerk"]);
