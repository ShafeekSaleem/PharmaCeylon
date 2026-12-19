import { formatDisplayDate, PO_PURPOSE_LABELS, isPoPurpose } from "@pharmaceylon/shared";
import type { ApiClient } from "../api/client";
import { formatMoney } from "../ui/format";
import { loadGoodsReturnDecision, loadPreparedReceiptDecision } from "./more-decisions";

/**
 * The phone's Approvals (M2 #398 Phase 3, widened after the Dec 14 review): the decisions an
 * owner or manager takes away from the counter, read fresh from each module and decided through the module's own routes,
 * with the same evidence the web sends (`apps/web/src/lib/notification-decisions.ts`). The phone
 * decides nothing itself: permission, self-approval and "this changed" are the server's checks,
 * and its refusals are shown as they come back.
 */

export const DECISION_KINDS = [
  "sale_refund.approve",
  "purchase_order.approve",
  "transfer.approve",
  "held_adjustment.approve",
  "supplier_cash_payout.approve",
  "stocktake.approve",
  "held_delivery.approve",
  "goods_return.approve",
  "prepared_receipt.approve",
] as const;

export type DecisionKind = (typeof DECISION_KINDS)[number];

export function isDecisionKind(kind: string): kind is DecisionKind {
  return (DECISION_KINDS as readonly string[]).includes(kind);
}

/** What to decide: the kind, the document's id, and the branch it belongs to. */
export type DecisionTarget = { kind: DecisionKind; entityId: string; branchId: string };

/**
 * Daily work ids are "po:<id>", "transfer:<id>", "adjustment:<id>", "refund:<id>", "payout:<id>",
 * "stocktake:<id>", "delivery:<id>", "return:<id>" and "prepared:<id>".
 */
export function entityIdOf(itemId: string): string {
  const colon = itemId.indexOf(":");
  return colon === -1 ? itemId : itemId.slice(colon + 1);
}

/** The words for each kind, as the mockups write them. */
export const KIND_WORDS: Record<
  DecisionKind,
  {
    label: string;
    noun: string;
    chip: string;
    icon:
      | "rotate-ccw"
      | "truck"
      | "repeat"
      | "trash-2"
      | "dollar-sign"
      | "clipboard"
      | "package"
      | "corner-up-left"
      | "inbox";
  }
> = {
  "sale_refund.approve": { label: "Refund", noun: "refund", chip: "Refunds", icon: "rotate-ccw" },
  "purchase_order.approve": {
    label: "Purchase order",
    noun: "purchase order",
    chip: "Purchase orders",
    icon: "truck",
  },
  "transfer.approve": { label: "Transfer", noun: "transfer", chip: "Transfers", icon: "repeat" },
  "held_adjustment.approve": {
    label: "Write-off",
    noun: "write-off",
    chip: "Write-offs",
    icon: "trash-2",
  },
  "supplier_cash_payout.approve": {
    label: "Cash payout",
    noun: "cash payout",
    chip: "Payouts",
    icon: "dollar-sign",
  },
  "stocktake.approve": {
    label: "Stocktake",
    noun: "stocktake",
    chip: "Stocktakes",
    icon: "clipboard",
  },
  "held_delivery.approve": {
    label: "Held delivery",
    noun: "held delivery",
    chip: "Deliveries",
    icon: "package",
  },
  "goods_return.approve": {
    label: "Supplier return",
    noun: "supplier return",
    chip: "Returns",
    icon: "corner-up-left",
  },
  "prepared_receipt.approve": {
    label: "Prepared delivery",
    noun: "prepared delivery",
    chip: "Prepared",
    icon: "inbox",
  },
};

type Review = { expectedVersion: number; expectedDigest: string };

/** Everything the decision screen shows, read fresh, plus how to carry out the choice. */
export type LoadedDecision = {
  kind: DecisionKind;
  entityId: string;
  branchId: string;
  /** "RF-0012", "PO-0031", "TR-0007"; a write-off has none. */
  reference: string | null;
  /** "Refund RF-0012", "Write-off of 12 × Amoxil 250mg". */
  subject: string;
  /** The money involved, when this person may see it. */
  amount: { label: string; value: string } | null;
  raisedBy: { id: string | null; name: string | null };
  raisedAt: string | null;
  /** When the document last changed, for "Last changed …". */
  changedAt: string | null;
  reason: string | null;
  lines: string[];
  facts: { label: string; value: string }[];
  /** What approving sets off, in one sentence. */
  next: string;
  /** Write-offs tell the requester why, so a reason is required there. */
  rejectNeedsReason: boolean;
  /** False when this can only be cancelled on its own page now. */
  canReject: boolean;
  /**
   * Set when Reject sends no reason (a payout is simply cancelled): the sheet asks to confirm
   * instead of offering reasons nobody would read.
   */
  rejectConfirm?: { title: string; body: string; action: string };
  /** The server says this person counted or raised it and may not approve their own. */
  selfBlocked?: boolean;
  /** Why it can't be approved from the phone yet (a step that is done on the web first). */
  waitsOnWeb?: string;
  /** Where the full review lives on the web. */
  href: string;
  approve: () => Promise<string>;
  reject: (reason: string | null) => Promise<string>;
  /**
   * Phone Phase 2 "Send back with a question": returns the document to whoever raised it, with
   * the question, instead of rejecting it. Only on kinds that can go back for changes (purchase
   * orders); absent elsewhere, and the screen then shows no Send back.
   */
  sendBack?: (question: string) => Promise<string>;
};

export const NO_LONGER_WAITING =
  "This is no longer waiting for a decision. Someone may have decided it already.";

export class NoLongerWaitingError extends Error {
  constructor() {
    super(NO_LONGER_WAITING);
    this.name = "NoLongerWaitingError";
  }
}

/** One approval id per document version, so a retried press can't approve twice. */
export function createApprovalIds(newId: () => string) {
  const ids = new Map<string, string>();
  return (entityId: string, review: Review) => {
    const slot = `${entityId}:${review.expectedVersion}:${review.expectedDigest}`;
    let id = ids.get(slot);
    if (!id) {
      id = newId();
      ids.set(slot, id);
    }
    return id;
  };
}

/** "Paracetamol 500mg × 200": one line of a document. */
function lineText(name: string | null | undefined, qty: number | null | undefined): string | null {
  if (!name) return null;
  return qty ? `${name} × ${qty}` : name;
}

function facts(rows: [string, string | null | undefined][]) {
  return rows
    .filter((row): row is [string, string] => Boolean(row[1]))
    .map(([label, value]) => ({ label, value }));
}

function money(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? formatMoney(number) : null;
}

/** "store_credit" → "Store credit". */
export function methodWords(method: string | null | undefined): string | null {
  if (!method) return null;
  const words = method.replace(/_/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : null;
}

type PurchaseOrderLine = {
  orderedQty: number;
  unitCost: string | number | null;
  discountPercent?: string | number | null;
  taxPercent?: string | number | null;
  product?: { name?: string | null } | null;
  /** Phone Phase 2: the unit cost last paid at this branch; null without cost access. */
  lastPaid?: { unitCost: string } | null;
};

/**
 * The order's total as the web works it out (units × cost, less discount, plus tax, plus
 * shipping), or `null` when any cost is hidden from this person.
 */
export function purchaseOrderTotal(
  items: PurchaseOrderLine[],
  shippingCharges: string | number | null | undefined,
): number | null {
  if (!items.length) return null;
  if (items.some((item) => item.unitCost === null || item.unitCost === undefined)) return null;
  const lines = items.reduce((sum, item) => {
    const base = (Number(item.orderedQty) || 0) * (Number(item.unitCost) || 0);
    const net = base - base * ((Number(item.discountPercent ?? 0) || 0) / 100);
    return sum + net + net * ((Number(item.taxPercent ?? 0) || 0) / 100);
  }, 0);
  return lines + (Number(shippingCharges ?? 0) || 0);
}

type RefundRequest = {
  id: string;
  requestNumber: string;
  invoiceNo: string | null;
  status: string;
  amount: string;
  reason: string | null;
  refundMethod?: string | null;
  requestedAt?: string | null;
  updatedAt?: string | null;
  approvalReview: Review | null;
  requester?: { id?: string | null; fullName?: string | null } | null;
  lines?: { productName?: string | null; qty?: number | null }[];
  /** Phone Phase 2: the sale's date and its counter's refunds this week (older APIs omit them). */
  saleSoldAt?: string | null;
  daysSinceSale?: number | null;
  counterRefundsThisWeek?: number | null;
};

type PurchaseOrder = {
  id: string;
  poNumber?: string | null;
  status: string;
  createdAt?: string | null;
  updatedAt?: string;
  createdBy?: string | null;
  creator?: { fullName?: string | null } | null;
  shippingCharges?: string | number | null;
  expectedOn?: string | null;
  /** Phone Work phase 3: what the order is for, and the words for "Other". */
  purpose?: string | null;
  purposeNote?: string | null;
  notes?: string | null;
  supplier?: { name?: string | null } | null;
  items?: PurchaseOrderLine[];
  /** Phone Phase 2: issued spend with this supplier this month; null without cost access. */
  supplierSpendThisMonth?: { amount: string } | null;
  /** Phone Phase 2: the latest send back, shown again once it is answered and resubmitted. */
  sentBack?: { question: string; answer?: string | null } | null;
};

type Transfer = {
  id: string;
  transferNumber?: string | null;
  status: string;
  createdAt?: string | null;
  updatedAt?: string | null;
  requestedBy?: string | null;
  fromBranch?: { name?: string | null } | null;
  toBranch?: { name?: string | null } | null;
  items?: {
    qty?: number | null;
    requestedQty?: number | null;
    product?: { name?: string | null } | null;
  }[];
  requester?: { id?: string | null; fullName?: string | null } | null;
  notes?: string | null;
  approvalReview?: Review | null;
};

type HeldWriteOff = {
  id: string;
  status: string;
  kindLabel: string;
  qty: number;
  value?: string | number | null;
  requestedAt?: string | null;
  updatedAt?: string | null;
  requestedBy?: string | null;
  approvalReview: Review;
  product: { name: string };
  batch: { batchNo: string; expiryDate?: string | null };
  requester: { id?: string | null; fullName: string };
  requestReason?: string | null;
  note?: string | null;
};

type CashPayout = {
  id: string;
  payoutNumber: string;
  status: string;
  supplier?: { name?: string | null } | null;
  purchaseOrder?: { poNumber?: string | null } | null;
  amount: string;
  paidOn?: string | null;
  reference?: string | null;
  notes?: string | null;
  approvalReview: Review | null;
  requester?: { id?: string | null; fullName?: string | null } | null;
  requestedAt?: string | null;
};

type StocktakeLine = {
  countedQty: number | null;
  adjustedVariance: number | null;
  countStatus: string;
  reviewReason?: string | null;
  product?: { name?: string | null } | null;
  batch?: { batchNo?: string | null } | null;
};

type Stocktake = {
  id: string;
  stocktakeNumber?: string | null;
  status: string;
  title?: string | null;
  areaLabel?: string | null;
  notes?: string | null;
  countedBy?: string | null;
  counter?: { id?: string | null; fullName?: string | null } | null;
  submittedAt?: string | null;
  updatedAt?: string | null;
  approvalReview: Review | null;
  executionApprovalId?: string | null;
  selfApprovalBlocked?: boolean;
  lines?: StocktakeLine[];
  lineCount?: number;
  varianceLineCount?: number | null;
  varianceValueApprox?: number | null;
};

type HeldDelivery = {
  id: string;
  status: string;
  approvalReview: Review;
  reasons?: string[];
  detail?: string | null;
  requestedAt?: string | null;
  requester?: { id?: string | null; fullName?: string | null } | null;
  purchaseOrder?: {
    id?: string;
    poNumber?: string | null;
    supplier?: { name?: string | null } | null;
  };
  delivery?: { lines?: unknown[]; supplierDeliveryNote?: string | null } | null;
};

/** "+3" or "-2": how far a counted line is from what was expected. */
function signed(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}

/** Why a held delivery was stopped, in the web's words. */
export function heldDeliveryReasons(reasons: readonly string[] | undefined): string | null {
  const words = [
    ...new Set(
      (reasons ?? []).map((reason) =>
        reason === "over_delivery" ? "More than ordered" : "Above the agreed price",
      ),
    ),
  ];
  return words.length ? words.join(" · ") : null;
}

/**
 * Whether a stocktake under review can be approved now, and if not, the step left on the web.
 * The server checks the same rules (`StocktakesService.approve`).
 */
export function stocktakeBlocker(stocktake: Pick<Stocktake, "status" | "lines">): string | null {
  if (stocktake.status === "submitted") {
    return "Start the review on the web first. The count is checked against stock there.";
  }
  const lines = stocktake.lines ?? [];
  if (lines.some((line) => line.countedQty === null || line.countedQty === undefined)) {
    return "Some lines are not counted yet. Finish the count before it can be approved.";
  }
  if (lines.some((line) => line.countStatus === "recount_requested")) {
    return "A recount was asked for. It can be approved once the recount is in.";
  }
  if (lines.some((line) => line.adjustedVariance && !line.reviewReason?.trim())) {
    return "Give a reason on the web for each line that differs, then approve it here.";
  }
  return null;
}

export type DecisionDeps = {
  client: ApiClient;
  approvalIdFor: (entityId: string, review: Review) => string;
};

/** Reads the document fresh from its module and returns how to decide it. */
export async function loadDecision(
  { client, approvalIdFor }: DecisionDeps,
  target: DecisionTarget,
  signal?: AbortSignal,
): Promise<LoadedDecision> {
  const { entityId: id, branchId, kind } = target;
  const enc = encodeURIComponent(id);
  const get = <T>(path: string) => client.get<T>(path, { branchId, signal });
  const post = (path: string, body?: unknown) => client.post<unknown>(path, body, { branchId });
  const reasonBody = (reason: string | null) => (reason ? { reason } : undefined);
  const base = { kind, entityId: id, branchId };

  switch (kind) {
    case "sale_refund.approve": {
      const refund = await get<RefundRequest>(`/sales/refund-requests/${enc}`);
      const review = refund.approvalReview;
      if (refund.status !== "prepared" || !review) throw new NoLongerWaitingError();
      return {
        ...base,
        reference: refund.requestNumber,
        subject: `Refund ${refund.requestNumber}`,
        amount: { label: "Refund", value: money(refund.amount) ?? `LKR ${refund.amount}` },
        raisedBy: { id: refund.requester?.id ?? null, name: refund.requester?.fullName ?? null },
        raisedAt: refund.requestedAt ?? null,
        changedAt: refund.updatedAt ?? null,
        reason: refund.reason?.trim() || null,
        lines: (refund.lines ?? [])
          .map((line) => lineText(line.productName, line.qty))
          .filter((line): line is string => line !== null),
        facts: facts([
          ["Sale", refund.invoiceNo],
          ["Paid back by", methodWords(refund.refundMethod)],
          ...refundSaleFacts(refund),
        ]),
        next: "If you approve, the refund waits at the counter, where the money is paid back.",
        rejectNeedsReason: false,
        canReject: true,
        href: `/sales?request=${enc}`,
        approve: async () => {
          await post(`/sales/refund-requests/${enc}/approve`, {
            approvalId: approvalIdFor(id, review),
            ...review,
          });
          return `${refund.requestNumber} approved. The refund is waiting at the counter.`;
        },
        reject: async (reason) => {
          await post(`/sales/refund-requests/${enc}/cancel`, reasonBody(reason));
          return `${refund.requestNumber} declined. Nothing was refunded.`;
        },
      };
    }
    case "purchase_order.approve": {
      const po = await get<PurchaseOrder>(`/purchasing/purchase-orders/${enc}`);
      if (po.status !== "pending_approval") throw new NoLongerWaitingError();
      const label = po.poNumber ?? "Purchase order";
      const items = po.items ?? [];
      const total = purchaseOrderTotal(items, po.shippingCharges);
      return {
        ...base,
        reference: po.poNumber ?? null,
        subject: po.poNumber ? `Purchase order ${po.poNumber}` : "Purchase order",
        amount:
          total !== null
            ? { label: "Order total", value: formatMoney(total) }
            : items.length
              ? { label: "Order total", value: "Hidden (no cost access)" }
              : null,
        raisedBy: { id: po.createdBy ?? null, name: po.creator?.fullName ?? null },
        raisedAt: po.createdAt ?? null,
        changedAt: po.updatedAt ?? null,
        reason: po.notes?.trim() || null,
        lines: items
          .map((item) => purchaseLineText(item))
          .filter((line): line is string => line !== null),
        facts: facts([
          ["Supplier", po.supplier?.name],
          ["For", purposeText(po.purpose, po.purposeNote)],
          ["Expected", po.expectedOn ? formatDisplayDate(po.expectedOn) : null],
          ...purchaseOrderFacts(po),
        ]),
        next: "If you approve, the order is issued to the supplier.",
        rejectNeedsReason: false,
        canReject: true,
        href: `/purchasing?po=${enc}`,
        approve: async () => {
          // Refused with "this order changed" if it was edited after this screen read it.
          await post(
            `/purchasing/purchase-orders/${enc}/approve`,
            po.updatedAt ? { expectedUpdatedAt: po.updatedAt } : undefined,
          );
          return `${label} approved. It has been issued to the supplier.`;
        },
        reject: async (reason) => {
          await post(`/purchasing/purchase-orders/${enc}/reject`, reasonBody(reason));
          return `${label} rejected.`;
        },
        sendBack: async (question) => {
          // Refused like Approve if the order changed or stopped waiting since this read.
          await post(`/purchasing/purchase-orders/${enc}/send-back`, {
            question,
            ...(po.updatedAt ? { expectedUpdatedAt: po.updatedAt } : {}),
          });
          return sentBackText(po.creator?.fullName);
        },
      };
    }
    case "transfer.approve": {
      const transfer = await get<Transfer>(`/transfers/${enc}`);
      const review = transfer.approvalReview;
      // Waiting = requested, or approved with its approval revoked; the review is only offered
      // while a decision is due.
      if (!["requested", "approved"].includes(transfer.status) || !review) {
        throw new NoLongerWaitingError();
      }
      const label = transfer.transferNumber ?? "Transfer";
      return {
        ...base,
        reference: transfer.transferNumber ?? null,
        subject: transfer.transferNumber ? `Transfer ${transfer.transferNumber}` : "Transfer",
        amount: null,
        raisedBy: {
          id: transfer.requester?.id ?? transfer.requestedBy ?? null,
          name: transfer.requester?.fullName ?? null,
        },
        raisedAt: transfer.createdAt ?? null,
        changedAt: transfer.updatedAt ?? null,
        reason: transfer.notes?.trim() || null,
        lines: (transfer.items ?? [])
          .map((item) => lineText(item.product?.name, item.requestedQty ?? item.qty))
          .filter((line): line is string => line !== null),
        facts: facts([
          ["From", transfer.fromBranch?.name],
          ["To", transfer.toBranch?.name],
        ]),
        next: "If you approve, the stock is held for it until it is sent.",
        rejectNeedsReason: false,
        canReject: transfer.status === "requested",
        href: `/transfers?transfer=${enc}`,
        approve: async () => {
          await post(`/transfers/${enc}/approve`, {
            approvalId: approvalIdFor(id, review),
            ...review,
          });
          return `${label} approved. Stock is held for it until it is sent.`;
        },
        reject: async (reason) => {
          await post(`/transfers/${enc}/reject`, reasonBody(reason));
          return `${label} rejected.`;
        },
      };
    }
    case "held_adjustment.approve": {
      const rows = await get<HeldWriteOff[]>("/inventory/held-adjustments");
      const row = rows.find((candidate) => candidate.id === id);
      if (!row || row.status !== "awaiting_approval") throw new NoLongerWaitingError();
      const value = money(row.value);
      return {
        ...base,
        reference: null,
        subject: `Write-off of ${row.qty} × ${row.product.name}`,
        amount: value ? { label: "Stock value", value } : null,
        raisedBy: { id: row.requester.id ?? row.requestedBy ?? null, name: row.requester.fullName },
        raisedAt: row.requestedAt ?? null,
        changedAt: row.updatedAt ?? null,
        reason: (row.requestReason ?? row.note)?.trim() || null,
        lines: [`${row.product.name} × ${row.qty}`],
        facts: facts([
          ["What happened", row.kindLabel],
          ["Batch", row.batch.batchNo],
          ["Expires", row.batch.expiryDate ? formatDisplayDate(row.batch.expiryDate) : null],
        ]),
        next: "If you approve, the stock changes only when the write-off is posted.",
        rejectNeedsReason: true,
        canReject: true,
        href: `/inventory?heldAdjustment=${enc}`,
        approve: async () => {
          await post(`/inventory/held-adjustments/${enc}/accept`, {
            approvalId: approvalIdFor(id, row.approvalReview),
            ...row.approvalReview,
          });
          return "Write-off approved. Stock changes only when it is posted.";
        },
        reject: async (reason) => {
          await post(`/inventory/held-adjustments/${enc}/reject`, { reason: reason ?? "" });
          return `Write-off rejected; ${row.requester.fullName} has been told why.`;
        },
      };
    }
    case "supplier_cash_payout.approve": {
      const payout = await get<CashPayout>(`/purchasing/cash-payouts/${enc}`);
      const review = payout.approvalReview;
      if (payout.status !== "prepared" || !review) throw new NoLongerWaitingError();
      const label = payout.payoutNumber;
      const supplier = payout.supplier?.name ?? null;
      return {
        ...base,
        reference: payout.payoutNumber,
        subject: supplier ? `Cash payout to ${supplier}` : `Cash payout ${payout.payoutNumber}`,
        amount: {
          label: "Cash from the drawer",
          value: money(payout.amount) ?? `LKR ${payout.amount}`,
        },
        raisedBy: { id: payout.requester?.id ?? null, name: payout.requester?.fullName ?? null },
        raisedAt: payout.requestedAt ?? null,
        changedAt: null,
        reason: payout.notes?.trim() || null,
        lines: [],
        facts: facts([
          ["Supplier", supplier],
          ["Purchase order", payout.purchaseOrder?.poNumber],
          ["Paid on", payout.paidOn ? formatDisplayDate(payout.paidOn) : null],
          ["Reference", payout.reference?.trim() || null],
        ]),
        next: "If you approve, the counter can pay the supplier this cash from the drawer.",
        rejectNeedsReason: false,
        canReject: true,
        rejectConfirm: {
          title: "Cancel this payout?",
          body: "No money is paid. Whoever prepared it can prepare a new one.",
          action: "Cancel payout",
        },
        href: `/purchasing/cash-payouts?payout=${enc}`,
        approve: async () => {
          await post(`/purchasing/cash-payouts/${enc}/approve`, {
            approvalId: approvalIdFor(id, review),
            ...review,
          });
          return `${label} approved. The counter can now pay it from the drawer.`;
        },
        reject: async () => {
          await post(`/purchasing/cash-payouts/${enc}/cancel`);
          return `${label} cancelled. No money was paid.`;
        },
      };
    }
    case "stocktake.approve": {
      const stocktake = await get<Stocktake>(`/stocktakes/${enc}`);
      const legacy = stocktake.status === "approved" && !stocktake.executionApprovalId;
      if (stocktake.status !== "submitted" && stocktake.status !== "under_review" && !legacy) {
        throw new NoLongerWaitingError();
      }
      const review = stocktake.approvalReview;
      const blocker =
        stocktakeBlocker(stocktake) ?? (review ? null : "Open it on the web to review it.");
      const label = stocktake.stocktakeNumber ?? "Stocktake";
      const differing = (stocktake.lines ?? []).filter((line) => line.adjustedVariance);
      const value =
        stocktake.varianceValueApprox === null || stocktake.varianceValueApprox === undefined
          ? null
          : formatMoney(stocktake.varianceValueApprox);
      const lineCount = stocktake.lineCount ?? stocktake.lines?.length ?? 0;
      return {
        ...base,
        reference: stocktake.stocktakeNumber ?? null,
        subject: stocktake.stocktakeNumber ? `Stocktake ${stocktake.stocktakeNumber}` : "Stocktake",
        amount: value ? { label: "Difference in stock value", value } : null,
        raisedBy: {
          id: stocktake.counter?.id ?? stocktake.countedBy ?? null,
          name: stocktake.counter?.fullName ?? null,
        },
        raisedAt: stocktake.submittedAt ?? null,
        changedAt: stocktake.updatedAt ?? null,
        reason: stocktake.notes?.trim() || null,
        lines: differing.map((line) => {
          const name = line.product?.name ?? "Item";
          const batch = line.batch?.batchNo ? ` (${line.batch.batchNo})` : "";
          const why = line.reviewReason?.trim() ? `: ${line.reviewReason.trim()}` : "";
          return `${name}${batch} ${signed(line.adjustedVariance ?? 0)}${why}`;
        }),
        facts: facts([
          ["Stocktake", stocktake.title?.trim() || null],
          ["Area", stocktake.areaLabel?.trim() || null],
          ["Lines counted", lineCount ? String(lineCount) : null],
          [
            "Lines that differ",
            stocktake.varianceLineCount === null || stocktake.varianceLineCount === undefined
              ? null
              : String(stocktake.varianceLineCount),
          ],
        ]),
        next: "If you approve, the stock changes only when the count is posted.",
        rejectNeedsReason: false,
        // Cancelling a count throws the counting away, so that stays on the web.
        canReject: false,
        selfBlocked: stocktake.selfApprovalBlocked === true,
        waitsOnWeb: blocker ?? undefined,
        href: `/stocktakes/${enc}`,
        approve: async () => {
          if (!review || blocker) throw new NoLongerWaitingError();
          await post(`/stocktakes/${enc}/approve`, {
            approvalId: approvalIdFor(id, review),
            ...review,
          });
          return `${label} approved. Stock changes when the count is posted.`;
        },
        reject: async () => {
          throw new Error("A stocktake is cancelled on the web.");
        },
      };
    }
    case "held_delivery.approve": {
      const rows = await get<HeldDelivery[]>(
        "/purchasing/held-deliveries?status=awaiting_approval",
      );
      const row = rows.find((candidate) => candidate.id === id);
      if (!row || row.status !== "awaiting_approval") throw new NoLongerWaitingError();
      const po = row.purchaseOrder;
      const poNumber = po?.poNumber ?? null;
      const items = row.delivery?.lines?.length ?? 0;
      const who = row.requester?.fullName ?? null;
      return {
        ...base,
        reference: poNumber,
        subject: poNumber ? `Held delivery for ${poNumber}` : "Held delivery",
        amount: null,
        raisedBy: { id: row.requester?.id ?? null, name: who },
        raisedAt: row.requestedAt ?? null,
        changedAt: null,
        reason: row.detail?.trim() || null,
        lines: [],
        facts: facts([
          ["Why it was held", heldDeliveryReasons(row.reasons)],
          ["Supplier", po?.supplier?.name],
          ["Delivery note", row.delivery?.supplierDeliveryNote?.trim() || null],
          ["Items", items ? String(items) : null],
        ]),
        next: "If you approve, the counter can receive it. Stock changes only when it is received.",
        rejectNeedsReason: true,
        canReject: true,
        href: po?.id ? `/purchasing?po=${encodeURIComponent(po.id)}&held=${enc}` : "/purchasing",
        approve: async () => {
          await post(`/purchasing/held-deliveries/${enc}/accept`, {
            approvalId: approvalIdFor(id, row.approvalReview),
            ...row.approvalReview,
          });
          return "Delivery approved. The counter can now receive it.";
        },
        reject: async (reason) => {
          await post(`/purchasing/held-deliveries/${enc}/reject`, { reason: reason ?? "" });
          return who ? `Delivery rejected; ${who} has been told why.` : "Delivery rejected.";
        },
      };
    }
    case "goods_return.approve":
      return loadGoodsReturnDecision({ client, approvalIdFor }, target, signal);
    case "prepared_receipt.approve":
      return loadPreparedReceiptDecision({ client, approvalIdFor }, target, signal);
  }
}

/** "Restock low stock", or the person's own words for Other. */
export function purposeText(
  purpose: string | null | undefined,
  note: string | null | undefined,
): string | null {
  if (!isPoPurpose(purpose)) return null;
  if (purpose === "other") return note?.trim() || PO_PURPOSE_LABELS.other;
  return PO_PURPOSE_LABELS[purpose];
}

/** Phone Phase 2: the longest question the server keeps (`SEND_BACK_TEXT_MAX`). */
export const SEND_BACK_QUESTION_MAX = 500;

/** "Nimal" from "Nimal Perera". */
export function firstNameOf(name: string | null | undefined): string | null {
  return name?.trim().split(/\s+/)[0] || null;
}

/** The sheet's question: "What do you want to ask Nimal?" */
export function sendBackPrompt(name: string | null | undefined): string {
  const first = firstNameOf(name);
  return first ? `What do you want to ask ${first}?` : "What do you want to ask?";
}

/** "Sent back to Nimal with your question." */
export function sentBackText(name: string | null | undefined): string {
  const first = firstNameOf(name);
  return first ? `Sent back to ${first} with your question.` : "Sent back with your question.";
}

/**
 * Phone Phase 2 "Decision details": "Paracetamol 500mg × 200 · LKR 12.50 each · LKR 2,500.00",
 * with "last paid LKR 11.00" when the last price differs. The line total is units × cost less
 * the line's discount, before tax (the order total adds tax and shipping). With costs hidden
 * (null) or no product name it stays "name × qty".
 */
export function purchaseLineText(item: PurchaseOrderLine): string | null {
  const base = lineText(item.product?.name, item.orderedQty);
  if (!base || item.unitCost === null || item.unitCost === undefined) return base;
  const unit = Number(item.unitCost);
  if (!Number.isFinite(unit)) return base;
  const gross = (Number(item.orderedQty) || 0) * unit;
  const total = gross - gross * ((Number(item.discountPercent ?? 0) || 0) / 100);
  const parts = [base, `${formatMoney(unit)} each`, formatMoney(total)];
  const last = item.lastPaid ? Number(item.lastPaid.unitCost) : NaN;
  if (Number.isFinite(last) && Math.abs(last - unit) >= 0.005) {
    parts.push(`last paid ${formatMoney(last)}`);
  }
  return parts.join(" · ");
}

/** This month's spend with the supplier, and a send back's question and answer once resubmitted. */
function purchaseOrderFacts(po: PurchaseOrder): [string, string | null | undefined][] {
  const rows: [string, string | null | undefined][] = [];
  if (po.supplierSpendThisMonth !== undefined) {
    const supplier = po.supplier?.name?.trim();
    rows.push([
      supplier ? `Spent with ${supplier} this month` : "Spent with supplier this month",
      po.supplierSpendThisMonth === null
        ? "Hidden (no cost access)"
        : money(po.supplierSpendThisMonth.amount),
    ]);
  }
  if (po.sentBack?.question) {
    rows.push(["Sent back with", po.sentBack.question]);
    rows.push(["Answer", po.sentBack.answer?.trim() || "No answer given"]);
  }
  return rows;
}

/** "Sale date", "Days since sale", "Refunds at this counter this week". */
function refundSaleFacts(refund: RefundRequest): [string, string | null | undefined][] {
  const days = refund.daysSinceSale;
  const count = refund.counterRefundsThisWeek;
  return [
    ["Sale date", refund.saleSoldAt ? formatDisplayDate(refund.saleSoldAt) : null],
    [
      "Days since sale",
      days === null || days === undefined ? null : days === 0 ? "Same day" : String(days),
    ],
    [
      "Refunds at this counter this week",
      count === null || count === undefined ? null : String(count),
    ],
  ];
}
