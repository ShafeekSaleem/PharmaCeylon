import { formatDisplayDate } from "@pharmaceylon/shared";
import { formatMoney } from "../ui/format";
import {
  type DecisionDeps,
  type DecisionTarget,
  type LoadedDecision,
  NoLongerWaitingError,
} from "./decisions";

/**
 * Phase 2 item 6 of the phone app plan ("More decisions on the phone", review issue 15): supplier
 * returns and prepared deliveries, decided through their modules' own routes with the same
 * evidence the web sends (`return-detail-modal.tsx`, `prepared-receipt-panel.tsx`). Approving
 * either moves nothing: sending the goods back and receiving the delivery stay at the counter
 * (`@CounterWork()` on `/returns/:id/complete` and `/purchasing/prepared-receipts/:id/post`).
 *
 * Cash collected (`collected_money.review`) and payment recovery (`payment_recovery.review`) are
 * not decisions: the first records a card-machine refund reference or the sale that took the
 * charge, the second has no action on the web yet. Both stay "Open" on the web.
 */

type Review = { expectedVersion: number; expectedDigest: string };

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

/** "Amoxil 250mg × 20 · batch B7". */
function batchLine(
  name: string,
  qty: number | null | undefined,
  batchNo: string | null | undefined,
  extra: (string | null)[] = [],
): string {
  return [qty ? `${name} × ${qty}` : name, batchNo ? `batch ${batchNo}` : null, ...extra]
    .filter(Boolean)
    .join(" · ");
}

type GoodsReturn = {
  id: string;
  returnNumber: string;
  type: string;
  status: string;
  reason?: string | null;
  notes?: string | null;
  amount?: string | number | null;
  requestedBy?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  approvalReview: Review | null;
  supplier?: { name?: string | null } | null;
  purchaseOrder?: { poNumber?: string | null } | null;
  goodsReceipt?: { grnNumber?: string | null } | null;
  requester?: { id?: string | null; fullName?: string | null } | null;
  items?: {
    qty?: number | null;
    product?: { name?: string | null } | null;
    batch?: { batchNo?: string | null } | null;
  }[];
};

/** A supplier return waiting for approval (`GET /returns/:id`, `returns.approve`). */
export async function loadGoodsReturnDecision(
  { client, approvalIdFor }: DecisionDeps,
  target: DecisionTarget,
  signal?: AbortSignal,
): Promise<LoadedDecision> {
  const { entityId: id, branchId, kind } = target;
  const enc = encodeURIComponent(id);
  const row = await client.get<GoodsReturn>(`/returns/${enc}`, { branchId, signal });
  const review = row.approvalReview;
  // Only a submitted supplier return is decided here; re-approving one whose evidence went stale
  // happens on the web, beside the dispatch it unblocks.
  if (row.type !== "supplier" || row.status !== "pending_approval" || !review) {
    throw new NoLongerWaitingError();
  }
  const label = row.returnNumber;
  const supplier = row.supplier?.name?.trim() || null;
  const value = money(row.amount);
  return {
    kind,
    entityId: id,
    branchId,
    reference: row.returnNumber,
    subject: supplier ? `Return to ${supplier}` : `Supplier return ${row.returnNumber}`,
    amount: value ? { label: "Return value", value } : null,
    raisedBy: {
      id: row.requester?.id ?? row.requestedBy ?? null,
      name: row.requester?.fullName ?? null,
    },
    raisedAt: row.createdAt ?? null,
    changedAt: row.updatedAt ?? null,
    reason: (row.reason ?? row.notes)?.trim() || null,
    lines: (row.items ?? []).map((item) =>
      batchLine(item.product?.name ?? "Item", item.qty, item.batch?.batchNo),
    ),
    facts: facts([
      ["Supplier", supplier],
      ["Purchase order", row.purchaseOrder?.poNumber],
      ["Delivery", row.goodsReceipt?.grnNumber],
    ]),
    next: "If you approve, the counter can send the goods back. Stock and the supplier's debit note change only then.",
    rejectNeedsReason: false,
    canReject: true,
    // The module's reject takes no reason: the return is simply closed.
    rejectConfirm: {
      title: "Reject this return?",
      body: "Nothing goes back to the supplier. Whoever raised it can raise a new one.",
      action: "Reject return",
    },
    href: `/returns?return=${enc}`,
    approve: async () => {
      await client.post<unknown>(
        `/returns/${enc}/approve`,
        { approvalId: approvalIdFor(id, review), ...review },
        { branchId },
      );
      return `${label} approved. The counter can now send the goods back.`;
    },
    reject: async () => {
      await client.post<unknown>(`/returns/${enc}/reject`, undefined, { branchId });
      return `${label} rejected. Nothing goes back to the supplier.`;
    },
  };
}

type PreparedLine = {
  productId: string;
  batchNo?: string | null;
  expiryDate?: string | null;
  receivedQty?: number | null;
  packs?: number | null;
  unitsPerPack?: number | null;
  freeQty?: number | null;
  rejectedQty?: number | null;
};

type PreparedReceipt = {
  id: string;
  purchaseOrderId: string;
  purchaseOrder?: {
    id?: string;
    poNumber?: string | null;
    supplier?: { name?: string | null } | null;
  };
  status: string;
  orderOpen?: boolean;
  notes?: string | null;
  approvalReview: Review | null;
  preparedBy?: { id?: string | null; fullName?: string | null } | null;
  preparedAt?: string | null;
  selfApprovalBlocked?: boolean;
  delivery?: {
    supplierDeliveryNote?: string | null;
    acceptOverDelivery?: boolean;
    acceptPriceVariance?: boolean;
    updateSupplierPrice?: boolean;
    lines?: PreparedLine[];
  } | null;
};

type OrderForNames = {
  items?: { productId?: string; product?: { name?: string | null } | null }[];
};

/** Units arriving on a prepared line, as the web counts them (`heldLineUnits`). */
export function preparedLineUnits(
  line: Pick<PreparedLine, "receivedQty" | "packs" | "unitsPerPack">,
): number {
  if (line.receivedQty !== null && line.receivedQty !== undefined) return line.receivedQty;
  return (line.packs ?? 0) * Math.max(line.unitsPerPack ?? 1, 1);
}

/** The exception choices the approval also confirms, in the web's words. */
export function preparedExceptions(delivery: PreparedReceipt["delivery"]): string | null {
  const words = [
    delivery?.acceptOverDelivery ? "More than ordered" : null,
    delivery?.acceptPriceVariance ? "A higher price" : null,
    delivery?.updateSupplierPrice ? "Updates the supplier's agreed prices" : null,
  ].filter(Boolean);
  return words.length ? words.join(" · ") : null;
}

/**
 * A delivery prepared away from the counter, waiting for approval (`GET
 * /purchasing/prepared-receipts?status=draft`, then the order for product names).
 */
export async function loadPreparedReceiptDecision(
  { client, approvalIdFor }: DecisionDeps,
  target: DecisionTarget,
  signal?: AbortSignal,
): Promise<LoadedDecision> {
  const { entityId: id, branchId, kind } = target;
  const enc = encodeURIComponent(id);
  const rows = await client.get<PreparedReceipt[]>("/purchasing/prepared-receipts?status=draft", {
    branchId,
    signal,
  });
  const row = rows.find((candidate) => candidate.id === id);
  if (!row || row.status !== "draft") throw new NoLongerWaitingError();
  const po = row.purchaseOrder;
  const poId = po?.id ?? row.purchaseOrderId;
  // Names only: the delivery lines carry product ids. A failed read still lets this be decided.
  const order = await client
    .get<OrderForNames>(`/purchasing/purchase-orders/${encodeURIComponent(poId)}`, {
      branchId,
      signal,
    })
    .catch(() => null);
  const names = new Map(
    (order?.items ?? [])
      .filter((item) => item.productId && item.product?.name)
      .map((item) => [item.productId!, item.product!.name!]),
  );
  const review = row.approvalReview;
  const poNumber = po?.poNumber ?? null;
  const delivery = row.delivery ?? null;
  const lines = delivery?.lines ?? [];
  const who = row.preparedBy?.fullName ?? null;
  return {
    kind,
    entityId: id,
    branchId,
    reference: poNumber,
    subject: poNumber ? `Prepared delivery for ${poNumber}` : "Prepared delivery",
    amount: null,
    raisedBy: { id: row.preparedBy?.id ?? null, name: who },
    raisedAt: row.preparedAt ?? null,
    changedAt: null,
    reason: row.notes?.trim() || null,
    lines: lines.map((line) =>
      batchLine(names.get(line.productId) ?? "Item", preparedLineUnits(line), line.batchNo, [
        line.freeQty ? `${line.freeQty} free` : null,
        line.rejectedQty ? `${line.rejectedQty} damaged` : null,
        line.expiryDate ? `expires ${formatDisplayDate(line.expiryDate.slice(0, 10))}` : null,
      ]),
    ),
    facts: facts([
      ["Supplier", po?.supplier?.name],
      ["Delivery note", delivery?.supplierDeliveryNote?.trim() || null],
      ["Also accepts", preparedExceptions(delivery)],
    ]),
    next: "If you approve, the counter receives it when the goods arrive. Stock and the supplier balance change only then.",
    rejectNeedsReason: true,
    canReject: true,
    selfBlocked: row.selfApprovalBlocked === true,
    // The order was closed for receiving after this was prepared: it can only be cancelled now.
    waitsOnWeb: review
      ? undefined
      : "The order is no longer open for receiving, so this can only be cancelled.",
    href: `/purchasing?po=${encodeURIComponent(poId)}`,
    approve: async () => {
      if (!review) throw new NoLongerWaitingError();
      await client.post<unknown>(
        `/purchasing/prepared-receipts/${enc}/approve`,
        { approvalId: approvalIdFor(id, review), ...review },
        { branchId },
      );
      return poNumber
        ? `Delivery for ${poNumber} approved. The counter receives it when the goods arrive.`
        : "Delivery approved. The counter receives it when the goods arrive.";
    },
    reject: async (reason) => {
      // Cancelling needs a reason (`CancelPreparedReceiptDto`); the sheet always sends one.
      await client.post<unknown>(
        `/purchasing/prepared-receipts/${enc}/cancel`,
        { reason: reason ?? "" },
        { branchId },
      );
      return "Prepared delivery cancelled. Nothing was received.";
    },
  };
}
