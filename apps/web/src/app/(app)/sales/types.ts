import type { OfflineSaleSyncState, SaleChannel } from "@pharmaceylon/shared";

export type { OfflineSaleSyncState };

export type SaleStatus = "posted" | "voided" | "refunded" | "partially_refunded";

export type PaymentMethod = "cash" | "card" | "mobile_wallet" | "credit" | "loyalty_points";

export type SaleAttribution = {
  channel: SaleChannel;
  terminal: { id: string; label: string } | null;
  register: {
    id: string;
    tillId: string;
    label: string;
    /** Till display name when the API adds it; absent until then. */
    tillLabel?: string | null;
  } | null;
  /** Till attribution when the API exposes it separately from the register row. */
  till?: { id: string; label: string } | null;
  shift: {
    id: string;
    shiftNumber: string;
    openedAt: string;
    closedAt: string | null;
  } | null;
};

/** One row of `GET /sales/history`. */
export type SaleListRow = SaleAttribution & {
  id: string;
  invoiceNo: string;
  status: SaleStatus;
  soldAt: string;
  grandTotal: string;
  branch: { id: string; name: string };
  itemCount: number;
  customerName: string | null;
  sellerName: string;
  /** How the customer paid; refund rows are left out. */
  paymentMethods: PaymentMethod[];
  /** The first few lines, "2× Paracetamol, 1× Cetirizine". */
  summary: string;
  offlineCommandId?: string | null;
  offlineSyncState?: OfflineSaleSyncState | null;
  reconciliationCaseId?: string | null;
  /** The one status the list shows (SH1 #530); the most urgent of status, refund, payment and sync. */
  displayStatus?: SaleDisplayStatus;
};

/** `displayStatus` on `GET /sales/history` rows. */
export type SaleDisplayStatus =
  | "paid"
  | "refund_waiting"
  | "payment_issue"
  | "not_sent"
  | "part_refunded"
  | "refunded"
  | "voided";

/** The Sales history tabs. "Needs a look" lists work records, not sales. */
export type SalesHistoryView = "all" | "needs-look" | "refunds" | "voided" | "offline";

/** What a "Needs a look" row is: the same records Daily work raises for the branch. */
export type NeedsLookKind = "refund" | "payment_recovery" | "collected_money" | "incident_note";

/** `GET /sales/history/needs-look` row. `reference` is the record the row opens. */
export type NeedsLookItem = {
  id: string;
  kind: NeedsLookKind;
  status: string;
  detail: string;
  reference: string;
  branchId: string;
  createdAt: string;
  sale: { id: string; invoiceNo: string | null } | null;
  amount: number | null;
};

export type NeedsLookPage = { items: NeedsLookItem[]; total: number };

/** `GET /sales/history/views`: rows per tab under the page's filters. */
export type SalesHistoryViewCounts = {
  all: number;
  refunds: number;
  voided: number;
  offline: number;
  needsLook: number;
};

export type SalesHistoryPage = {
  items: SaleListRow[];
  total: number;
  page: number;
  pageSize: number;
};

export type SalesHistoryRegisterOption = {
  registerId: string;
  tillId: string;
  label: string;
  branchId: string;
  tillLabel?: string | null;
};

export type SalesHistoryShiftOption = {
  shiftId: string;
  shiftNumber: string;
  branchId: string;
  registerId: string;
  registerLabel: string;
  openedAt: string;
  closedAt: string | null;
};

export type SalesHistoryTerminalOption = {
  terminalId: string;
  label: string;
  branchId: string;
};

export type OfflineSyncStateOption = { value: OfflineSaleSyncState; label: string };

export type SalesHistoryOptions = {
  branches: { id: string; name: string }[];
  /** The tenant's timezone, which the API reads `from`/`to` in. */
  timezone?: string;
  sellers: { id: string; fullName: string }[];
  registers: SalesHistoryRegisterOption[];
  terminals: SalesHistoryTerminalOption[];
  /** Present once the API exposes a shift pick-list; omitted until then. */
  shifts?: SalesHistoryShiftOption[];
  offlineSyncStates?: OfflineSyncStateOption[];
};

/** `GET /sales/history/:id`. Costs are `null` when the caller lacks `costs.view` there. */
export type SaleDetail = SaleAttribution & {
  id: string;
  invoiceNo: string;
  status: SaleStatus;
  soldAt: string;
  subtotal: string;
  discountTotal: string;
  taxTotal: string;
  grandTotal: string;
  amountPaid: string;
  changeDue: string;
  costTotal: string | null;
  notes: string | null;
  branch: { id: string; name: string };
  customer: { id: string; fullName: string; phone: string | null } | null;
  prescription: { id: string; rxNumber: string; patientName: string; doctorName: string } | null;
  seller: { id: string; fullName: string };
  dispenser: { id: string; fullName: string } | null;
  items: {
    id: string;
    qty: number;
    unitPrice: string;
    discountAmount: string;
    taxAmount: string;
    lineTotal: string;
    unitCost: string | null;
    product: { id: string; name: string; sku: string; unit: string | null };
    batch: { id: string; batchNo: string; expiryDate: string };
  }[];
  /** Refunds are negative rows referenced `POS refund <returnNumber>`. */
  payments: {
    id: string;
    method: PaymentMethod;
    amount: string;
    reference: string | null;
    createdAt: string;
  }[];
  refunds: { id: string; returnNumber: string; amount: string; createdAt: string }[];
  offlineCommandId?: string | null;
  offlineSyncState?: OfflineSaleSyncState | null;
  reconciliationCaseId?: string | null;
  offlineReceipt?: { receiptNumber: string; recordedAt: string; syncedAt: string } | null;
  /**
   * What the customer has paid back on this sale's credit and still owes. Null for a sale not
   * on credit, a voided one, or a reader without `customers.view` at its branch.
   */
  credit?: { paidBack: string; owed: string } | null;
  displayStatus?: SaleDisplayStatus;
};

export type SalesChannelChip = "all" | SaleChannel;

/**
 * Server-side filters for sales history. Branch scope comes from the top-bar switch
 * (`x-branch-id`), not from this object.
 */
export type SalesFilters = {
  from: string;
  to: string;
  soldBy: string;
  paymentMethod: PaymentMethod | "all";
  /** The one search box: receipt, product, batch, barcode, phone, amount or card. */
  q: string;
  /** Sale total bounds, as typed; empty for none. */
  minTotal: string;
  maxTotal: string;
  /** Part of the customer's phone; offered only with `customers.view`. */
  customerPhone: string;
  channel: SalesChannelChip;
  registerId: string;
  tillId: string;
  shiftId: string;
  offlineSyncState: OfflineSaleSyncState | "all";
  /** The tab; `needs-look` lists work records, so the sales query reads it as `all`. */
  view: SalesHistoryView;
  /** `current`: the branch in the top bar. `all`: every branch the caller can view (SH1 PR 8). */
  branchScope: "current" | "all";
  /**
   * The batch trace's "Show every sale": sales with a line from this batch of this product,
   * voids left out. Unlike the search box it matches nothing else (SH1 PR 9).
   */
  batch?: { batchNo: string; productId: string; label: string } | null;
};

/** W11 recovery queue rows — canonical shapes live in `@pharmaceylon/shared`. */
export type {
  CollectedMoneyRow,
  PaymentRecoveryRow,
  SaleIncidentNoteRow,
} from "@pharmaceylon/shared";

type Person = { id: string; fullName: string } | null;

/** A refund prepared remotely (`/sales/refund-requests`). It waits at the counter to be executed. */
export type SaleRefundRequest = {
  id: string;
  requestNumber: string;
  saleId: string;
  invoiceNo: string | null;
  status: "prepared" | "approved" | "executed" | "cancelled";
  lines: { productId: string; batchId: string; productName?: string | null; batchNo?: string | null; qty: number; unitPrice: string; disposition: "restock" | "quarantine" }[];
  amount: string;
  refundMethod: PaymentMethod | null;
  reasonCode: string | null;
  reason: string;
  /** Over the tenant's refund threshold: needs someone who approves returns. */
  approvalRequired: boolean;
  executionApprovalId: string | null;
  approvalRevoked: boolean;
  /** Nothing more is needed before the counter refunds it. */
  readyAtCounter: boolean;
  approvalReview: { expectedVersion: number; expectedDigest: string } | null;
  approvalVersion: number;
  requester: Person;
  requestedAt: string;
  approver: Person;
  approvedAt: string | null;
  executor: Person;
  executedAt: string | null;
  goodsReturnId: string | null;
  cancelledBy: Person;
  cancelledAt: string | null;
};

/** One line of a sale's Activity tab (SH1 #530 PR 7): an audit event or a team note. */
export type SaleActivityEntry = {
  id: string;
  /** An audit event name (`sale.posted`, `sale.refund_approved`, …) or `sale.note`. */
  kind: string;
  at: string;
  actor: { id: string; fullName: string } | null;
  body?: string;
  details: Record<string, unknown>;
};

/** One batch on `GET /sales/history/batch-trace` (SH1 #530 PR 9). */
export type BatchTrace = {
  batchNo: string;
  product: { id: string; name: string; genericName: string | null };
  expiryDate: string;
  quarantined: boolean;
  sales: number;
  branches: number;
  /** Still with customers: sold less what came back on completed customer returns. */
  units: number;
  returnedUnits?: number;
  namedCustomers: number;
  walkIn: number;
  firstSoldAt: string | null;
  lastSoldAt: string | null;
};
