import { formatDisplayDate, isPoPurpose, type PoPurpose } from "@pharmaceylon/shared";
import type { ApiClient } from "../api/client";
import { localDateWords } from "../i18n/dates";
import { type Phrase, t } from "../i18n/words";
import { formatMoney } from "../ui/format";
import { decideWords as words } from "./decide.words";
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

type KindIcon =
  | "rotate-ccw"
  | "truck"
  | "repeat"
  | "trash-2"
  | "dollar-sign"
  | "clipboard"
  | "package"
  | "corner-up-left"
  | "inbox";

/** A kind's words, read in the phone's language each time they are shown. */
function kindWords(icon: KindIcon, label: Phrase, noun: Phrase, chip: Phrase) {
  return {
    get label() {
      return t(label);
    },
    get noun() {
      return t(noun);
    },
    get chip() {
      return t(chip);
    },
    icon,
  };
}

/** The words for each kind, as the mockups write them. */
export const KIND_WORDS: Record<
  DecisionKind,
  { readonly label: string; readonly noun: string; readonly chip: string; icon: KindIcon }
> = {
  "sale_refund.approve": kindWords(
    "rotate-ccw",
    words.refundLabel,
    words.refundNoun,
    words.refundChip,
  ),
  "purchase_order.approve": kindWords(
    "truck",
    words.purchaseOrderLabel,
    words.purchaseOrderNoun,
    words.purchaseOrderChip,
  ),
  "transfer.approve": kindWords(
    "repeat",
    words.transferLabel,
    words.transferNoun,
    words.transferChip,
  ),
  "held_adjustment.approve": kindWords(
    "trash-2",
    words.writeOffLabel,
    words.writeOffNoun,
    words.writeOffChip,
  ),
  "supplier_cash_payout.approve": kindWords(
    "dollar-sign",
    words.payoutLabel,
    words.payoutNoun,
    words.payoutChip,
  ),
  "stocktake.approve": kindWords(
    "clipboard",
    words.stocktakeLabel,
    words.stocktakeNoun,
    words.stocktakeChip,
  ),
  "held_delivery.approve": kindWords(
    "package",
    words.heldDeliveryLabel,
    words.heldDeliveryNoun,
    words.heldDeliveryChip,
  ),
  "goods_return.approve": kindWords(
    "corner-up-left",
    words.goodsReturnLabel,
    words.goodsReturnNoun,
    words.goodsReturnChip,
  ),
  "prepared_receipt.approve": kindWords(
    "inbox",
    words.preparedLabel,
    words.preparedNoun,
    words.preparedChip,
  ),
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

/** In English; the error itself carries the phone's language when it is made. */
export const NO_LONGER_WAITING = words.noLongerWaiting.en;

export class NoLongerWaitingError extends Error {
  constructor() {
    super(t(words.noLongerWaiting));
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

/** A date from the API, as the web shows it, with the month in the phone's language. */
function dateText(value: string): string {
  return localDateWords(formatDisplayDate(value));
}

/** The API's payment methods (`PaymentMethod`), in the phone's language. */
const METHOD_WORDS: Record<string, Phrase> = {
  cash: words.methodCash,
  card: words.methodCard,
  mobile_wallet: words.methodMobileWallet,
  credit: words.methodCredit,
  loyalty_points: words.methodLoyaltyPoints,
};

/** "mobile_wallet" → "Mobile wallet"; one the phone doesn't know: "store_credit" → "Store credit". */
export function methodWords(method: string | null | undefined): string | null {
  if (!method) return null;
  const known = METHOD_WORDS[method.trim()];
  if (known) return t(known);
  const text = method.replace(/_/g, " ").trim();
  return text ? text[0].toUpperCase() + text.slice(1) : null;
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
  const reasonWords = [
    ...new Set(
      (reasons ?? []).map((reason) =>
        t(reason === "over_delivery" ? words.overDelivery : words.overPrice),
      ),
    ),
  ];
  return reasonWords.length ? reasonWords.join(" · ") : null;
}

/**
 * Whether a stocktake under review can be approved now, and if not, the step left on the web.
 * The server checks the same rules (`StocktakesService.approve`).
 */
export function stocktakeBlocker(stocktake: Pick<Stocktake, "status" | "lines">): string | null {
  if (stocktake.status === "submitted") {
    return t(words.stocktakeStartReview);
  }
  const lines = stocktake.lines ?? [];
  if (lines.some((line) => line.countedQty === null || line.countedQty === undefined)) {
    return t(words.stocktakeNotCounted);
  }
  if (lines.some((line) => line.countStatus === "recount_requested")) {
    return t(words.stocktakeRecount);
  }
  if (lines.some((line) => line.adjustedVariance && !line.reviewReason?.trim())) {
    return t(words.stocktakeGiveReasons);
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
        subject: t(words.refundSubject, { number: refund.requestNumber }),
        amount: {
          label: t(words.refundLabel),
          value: money(refund.amount) ?? `LKR ${refund.amount}`,
        },
        raisedBy: { id: refund.requester?.id ?? null, name: refund.requester?.fullName ?? null },
        raisedAt: refund.requestedAt ?? null,
        changedAt: refund.updatedAt ?? null,
        reason: refund.reason?.trim() || null,
        lines: (refund.lines ?? [])
          .map((line) => lineText(line.productName, line.qty))
          .filter((line): line is string => line !== null),
        facts: facts([
          [t(words.factSale), refund.invoiceNo],
          [t(words.factPaidBackBy), methodWords(refund.refundMethod)],
          ...refundSaleFacts(refund),
        ]),
        next: t(words.refundNext),
        rejectNeedsReason: false,
        canReject: true,
        href: `/sales?request=${enc}`,
        approve: async () => {
          await post(`/sales/refund-requests/${enc}/approve`, {
            approvalId: approvalIdFor(id, review),
            ...review,
          });
          return t(words.refundApproved, { number: refund.requestNumber });
        },
        reject: async (reason) => {
          await post(`/sales/refund-requests/${enc}/cancel`, reasonBody(reason));
          return t(words.refundDeclined, { number: refund.requestNumber });
        },
      };
    }
    case "purchase_order.approve": {
      const po = await get<PurchaseOrder>(`/purchasing/purchase-orders/${enc}`);
      if (po.status !== "pending_approval") throw new NoLongerWaitingError();
      const label = po.poNumber ?? t(words.purchaseOrderLabel);
      const items = po.items ?? [];
      const total = purchaseOrderTotal(items, po.shippingCharges);
      return {
        ...base,
        reference: po.poNumber ?? null,
        subject: po.poNumber
          ? t(words.poSubject, { number: po.poNumber })
          : t(words.purchaseOrderLabel),
        amount:
          total !== null
            ? { label: t(words.orderTotal), value: formatMoney(total) }
            : items.length
              ? { label: t(words.orderTotal), value: t(words.hiddenNoCost) }
              : null,
        raisedBy: { id: po.createdBy ?? null, name: po.creator?.fullName ?? null },
        raisedAt: po.createdAt ?? null,
        changedAt: po.updatedAt ?? null,
        reason: po.notes?.trim() || null,
        lines: items
          .map((item) => purchaseLineText(item))
          .filter((line): line is string => line !== null),
        facts: facts([
          [t(words.factSupplier), po.supplier?.name],
          [t(words.factFor), purposeText(po.purpose, po.purposeNote)],
          [t(words.factExpected), po.expectedOn ? dateText(po.expectedOn) : null],
          ...purchaseOrderFacts(po),
        ]),
        next: t(words.poNext),
        rejectNeedsReason: false,
        canReject: true,
        href: `/purchasing?po=${enc}`,
        approve: async () => {
          // Refused with "this order changed" if it was edited after this screen read it.
          await post(
            `/purchasing/purchase-orders/${enc}/approve`,
            po.updatedAt ? { expectedUpdatedAt: po.updatedAt } : undefined,
          );
          return t(words.poApproved, { label });
        },
        reject: async (reason) => {
          await post(`/purchasing/purchase-orders/${enc}/reject`, reasonBody(reason));
          return t(words.labelRejected, { label });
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
      const label = transfer.transferNumber ?? t(words.transferLabel);
      return {
        ...base,
        reference: transfer.transferNumber ?? null,
        subject: transfer.transferNumber
          ? t(words.transferSubject, { number: transfer.transferNumber })
          : t(words.transferLabel),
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
          [t(words.factFrom), transfer.fromBranch?.name],
          [t(words.factTo), transfer.toBranch?.name],
        ]),
        next: t(words.transferNext),
        rejectNeedsReason: false,
        canReject: transfer.status === "requested",
        href: `/transfers?transfer=${enc}`,
        approve: async () => {
          await post(`/transfers/${enc}/approve`, {
            approvalId: approvalIdFor(id, review),
            ...review,
          });
          return t(words.transferApproved, { label });
        },
        reject: async (reason) => {
          await post(`/transfers/${enc}/reject`, reasonBody(reason));
          return t(words.labelRejected, { label });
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
        subject: t(words.writeOffSubject, { qty: row.qty, name: row.product.name }),
        amount: value ? { label: t(words.stockValue), value } : null,
        raisedBy: { id: row.requester.id ?? row.requestedBy ?? null, name: row.requester.fullName },
        raisedAt: row.requestedAt ?? null,
        changedAt: row.updatedAt ?? null,
        reason: (row.requestReason ?? row.note)?.trim() || null,
        lines: [`${row.product.name} × ${row.qty}`],
        facts: facts([
          [t(words.factWhatHappened), row.kindLabel],
          [t(words.factBatch), row.batch.batchNo],
          [t(words.factExpires), row.batch.expiryDate ? dateText(row.batch.expiryDate) : null],
        ]),
        next: t(words.writeOffNext),
        rejectNeedsReason: true,
        canReject: true,
        href: `/inventory?heldAdjustment=${enc}`,
        approve: async () => {
          await post(`/inventory/held-adjustments/${enc}/accept`, {
            approvalId: approvalIdFor(id, row.approvalReview),
            ...row.approvalReview,
          });
          return t(words.writeOffApproved);
        },
        reject: async (reason) => {
          await post(`/inventory/held-adjustments/${enc}/reject`, { reason: reason ?? "" });
          return t(words.writeOffRejected, { name: row.requester.fullName });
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
        subject: supplier
          ? t(words.payoutTo, { supplier })
          : t(words.payoutNumbered, { number: payout.payoutNumber }),
        amount: {
          label: t(words.cashFromDrawer),
          value: money(payout.amount) ?? `LKR ${payout.amount}`,
        },
        raisedBy: { id: payout.requester?.id ?? null, name: payout.requester?.fullName ?? null },
        raisedAt: payout.requestedAt ?? null,
        changedAt: null,
        reason: payout.notes?.trim() || null,
        lines: [],
        facts: facts([
          [t(words.factSupplier), supplier],
          [t(words.factPurchaseOrder), payout.purchaseOrder?.poNumber],
          [t(words.factPaidOn), payout.paidOn ? dateText(payout.paidOn) : null],
          [t(words.factReference), payout.reference?.trim() || null],
        ]),
        next: t(words.payoutNext),
        rejectNeedsReason: false,
        canReject: true,
        rejectConfirm: {
          title: t(words.payoutCancelTitle),
          body: t(words.payoutCancelBody),
          action: t(words.payoutCancelAction),
        },
        href: `/purchasing/cash-payouts?payout=${enc}`,
        approve: async () => {
          await post(`/purchasing/cash-payouts/${enc}/approve`, {
            approvalId: approvalIdFor(id, review),
            ...review,
          });
          return t(words.payoutApproved, { label });
        },
        reject: async () => {
          await post(`/purchasing/cash-payouts/${enc}/cancel`);
          return t(words.payoutCancelled, { label });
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
      const blocker = stocktakeBlocker(stocktake) ?? (review ? null : t(words.stocktakeOpenOnWeb));
      const label = stocktake.stocktakeNumber ?? t(words.stocktakeLabel);
      const differing = (stocktake.lines ?? []).filter((line) => line.adjustedVariance);
      const value =
        stocktake.varianceValueApprox === null || stocktake.varianceValueApprox === undefined
          ? null
          : formatMoney(stocktake.varianceValueApprox);
      const lineCount = stocktake.lineCount ?? stocktake.lines?.length ?? 0;
      return {
        ...base,
        reference: stocktake.stocktakeNumber ?? null,
        subject: stocktake.stocktakeNumber
          ? t(words.stocktakeSubject, { number: stocktake.stocktakeNumber })
          : t(words.stocktakeLabel),
        amount: value ? { label: t(words.stockDifference), value } : null,
        raisedBy: {
          id: stocktake.counter?.id ?? stocktake.countedBy ?? null,
          name: stocktake.counter?.fullName ?? null,
        },
        raisedAt: stocktake.submittedAt ?? null,
        changedAt: stocktake.updatedAt ?? null,
        reason: stocktake.notes?.trim() || null,
        lines: differing.map((line) => {
          const name = line.product?.name ?? t(words.item);
          const batch = line.batch?.batchNo ? ` (${line.batch.batchNo})` : "";
          const why = line.reviewReason?.trim() ? `: ${line.reviewReason.trim()}` : "";
          return `${name}${batch} ${signed(line.adjustedVariance ?? 0)}${why}`;
        }),
        facts: facts([
          [t(words.factStocktake), stocktake.title?.trim() || null],
          [t(words.factArea), stocktake.areaLabel?.trim() || null],
          [t(words.factLinesCounted), lineCount ? String(lineCount) : null],
          [
            t(words.factLinesDiffer),
            stocktake.varianceLineCount === null || stocktake.varianceLineCount === undefined
              ? null
              : String(stocktake.varianceLineCount),
          ],
        ]),
        next: t(words.stocktakeNext),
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
          return t(words.stocktakeApproved, { label });
        },
        reject: async () => {
          throw new Error(t(words.stocktakeCancelOnWeb));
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
        subject: poNumber ? t(words.heldDeliveryFor, { po: poNumber }) : t(words.heldDeliveryLabel),
        amount: null,
        raisedBy: { id: row.requester?.id ?? null, name: who },
        raisedAt: row.requestedAt ?? null,
        changedAt: null,
        reason: row.detail?.trim() || null,
        lines: [],
        facts: facts([
          [t(words.factWhyHeld), heldDeliveryReasons(row.reasons)],
          [t(words.factSupplier), po?.supplier?.name],
          [t(words.factDeliveryNote), row.delivery?.supplierDeliveryNote?.trim() || null],
          [t(words.factItems), items ? String(items) : null],
        ]),
        next: t(words.heldDeliveryNext),
        rejectNeedsReason: true,
        canReject: true,
        href: po?.id ? `/purchasing?po=${encodeURIComponent(po.id)}&held=${enc}` : "/purchasing",
        approve: async () => {
          await post(`/purchasing/held-deliveries/${enc}/accept`, {
            approvalId: approvalIdFor(id, row.approvalReview),
            ...row.approvalReview,
          });
          return t(words.deliveryApproved);
        },
        reject: async (reason) => {
          await post(`/purchasing/held-deliveries/${enc}/reject`, { reason: reason ?? "" });
          return who ? t(words.deliveryRejectedTold, { name: who }) : t(words.deliveryRejected);
        },
      };
    }
    case "goods_return.approve":
      return loadGoodsReturnDecision({ client, approvalIdFor }, target, signal);
    case "prepared_receipt.approve":
      return loadPreparedReceiptDecision({ client, approvalIdFor }, target, signal);
  }
}

/** `PO_PURPOSE_LABELS` from `@pharmaceylon/shared`, in the phone's language. */
const PURPOSE_WORDS: Record<PoPurpose, Phrase> = {
  restock_low_stock: words.purposeRestock,
  customer_order: words.purposeCustomerOrder,
  replace_expired_damaged: words.purposeReplace,
  new_product: words.purposeNewProduct,
  seasonal_demand: words.purposeSeasonal,
  other: words.purposeOther,
};

/** "Restock low stock", or the person's own words for Other. */
export function purposeText(
  purpose: string | null | undefined,
  note: string | null | undefined,
): string | null {
  if (!isPoPurpose(purpose)) return null;
  if (purpose === "other") return note?.trim() || t(PURPOSE_WORDS.other);
  return t(PURPOSE_WORDS[purpose]);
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
  return first ? t(words.askWho, { name: first }) : t(words.askAnyone);
}

/** "Sent back to Nimal with your question." */
export function sentBackText(name: string | null | undefined): string {
  const first = firstNameOf(name);
  return first ? t(words.sentBackTo, { name: first }) : t(words.sentBack);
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
  const parts = [base, t(words.eachPrice, { amount: formatMoney(unit) }), formatMoney(total)];
  const last = item.lastPaid ? Number(item.lastPaid.unitCost) : NaN;
  if (Number.isFinite(last) && Math.abs(last - unit) >= 0.005) {
    parts.push(t(words.lastPaid, { amount: formatMoney(last) }));
  }
  return parts.join(" · ");
}

/** This month's spend with the supplier, and a send back's question and answer once resubmitted. */
function purchaseOrderFacts(po: PurchaseOrder): [string, string | null | undefined][] {
  const rows: [string, string | null | undefined][] = [];
  if (po.supplierSpendThisMonth !== undefined) {
    const supplier = po.supplier?.name?.trim();
    rows.push([
      supplier ? t(words.factSpentWith, { supplier }) : t(words.factSpentWithSupplier),
      po.supplierSpendThisMonth === null
        ? t(words.hiddenNoCost)
        : money(po.supplierSpendThisMonth.amount),
    ]);
  }
  if (po.sentBack?.question) {
    rows.push([t(words.factSentBackWith), po.sentBack.question]);
    rows.push([t(words.factAnswer), po.sentBack.answer?.trim() || t(words.noAnswer)]);
  }
  return rows;
}

/** "Sale date", "Days since sale", "Refunds at this counter this week". */
function refundSaleFacts(refund: RefundRequest): [string, string | null | undefined][] {
  const days = refund.daysSinceSale;
  const count = refund.counterRefundsThisWeek;
  return [
    [t(words.factSaleDate), refund.saleSoldAt ? dateText(refund.saleSoldAt) : null],
    [
      t(words.factDaysSinceSale),
      days === null || days === undefined ? null : days === 0 ? t(words.sameDay) : String(days),
    ],
    [t(words.factCounterRefunds), count === null || count === undefined ? null : String(count)],
  ];
}
