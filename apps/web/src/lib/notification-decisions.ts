import { DISPLAY_LOCALE, formatDisplayDate } from "@pharmaceylon/shared";
import { poTotals } from "@/app/(app)/purchasing/utils";
import { apiJson } from "./auth-client";
import type { DecisionAction, DecisionKind } from "./notifications-client";

/**
 * Owner decision D1 (N1 #391): Approve and Reject on a notification call the module's own
 * approval routes, with the same evidence the module page sends (version and digest of what
 * the approver saw, a fresh approval id per version). Nothing is decided by changing a
 * notification, and the API's own checks (permission, self-approval, stale document) still
 * apply: their refusals are shown as they come back.
 */

type Review = { expectedVersion: number; expectedDigest: string };

/** What the confirm step shows, read fresh from the module, plus how to carry out the choice. */
export type LoadedDecision = {
  kind: DecisionKind;
  /** Short label for the document ("Refund RF-0012"). */
  subject: string;
  /** A few facts the approver should see before deciding. */
  facts: Array<{ label: string; value: string }>;
  /** Write-offs tell the requester why; the others take no reason. */
  rejectNeedsReason: boolean;
  /** False when this document can only be cancelled on its own page now. */
  canReject: boolean;
  rejectLabel: string;
  /** Where the full review lives. */
  href: string;
  approve: () => Promise<string>;
  reject: (reason: string) => Promise<string>;
};

const approvalIds = new Map<string, string>();

/** One approval id per document version, so a retried click can't approve twice. */
function approvalIdFor(entityId: string, review: Review) {
  const slot = `${entityId}:${review.expectedVersion}:${review.expectedDigest}`;
  let id = approvalIds.get(slot);
  if (!id) {
    id = crypto.randomUUID();
    approvalIds.set(slot, id);
  }
  return id;
}

function post<T>(path: string, branchId: string, body?: unknown) {
  return apiJson<T>(path, {
    method: "POST",
    headers: {
      "x-branch-id": branchId,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function get<T>(path: string, branchId: string) {
  return apiJson<T>(path, { headers: { "x-branch-id": branchId } });
}

function noLongerWaiting(): never {
  throw new Error(
    "This is no longer waiting for a decision. Someone may have decided it already.",
  );
}

type RefundRequest = {
  id: string;
  requestNumber: string;
  invoiceNo: string | null;
  status: string;
  amount: string;
  reason: string;
  approvalReview: Review | null;
  requester?: { fullName?: string | null } | null;
};

type PurchaseOrderLine = {
  orderedQty: number;
  unitCost: string | null;
  discountPercent?: string | number;
  taxPercent?: string | number;
  product?: { name?: string | null } | null;
};

type PurchaseOrder = {
  id: string;
  poNumber?: string | null;
  status: string;
  updatedAt?: string;
  shippingCharges?: string | number | null;
  expectedOn?: string | null;
  supplier?: { name?: string | null } | null;
  items?: PurchaseOrderLine[];
};

type TransferLine = {
  qty?: number;
  requestedQty?: number;
  product?: { name?: string | null } | null;
};

/** "Paracetamol 500mg × 200, Amoxil × 50 and 4 more" — the first lines of a document. */
export function topLines(lines: Array<{ name?: string | null; qty?: number }>, shown = 3): string | null {
  const named = lines.filter((line) => line.name);
  if (!named.length) return null;
  const head = named
    .slice(0, shown)
    .map((line) => (line.qty ? `${line.name} × ${line.qty}` : String(line.name)))
    .join(", ");
  const more = named.length - shown;
  return more > 0 ? `${head} and ${more} more` : head;
}

/** The order's total as its page works it out, or null when costs are hidden from this person. */
export function purchaseOrderTotal(po: PurchaseOrder): string | null {
  const items = po.items ?? [];
  if (!items.length || items.some((item) => item.unitCost === null || item.unitCost === undefined)) return null;
  const total = poTotals(items as never, po.shippingCharges ?? 0).grandTotal;
  return `Rs ${total.toLocaleString(DISPLAY_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

type Transfer = {
  id: string;
  transferNumber?: string | null;
  status: string;
  fromBranch?: { name?: string | null } | null;
  toBranch?: { name?: string | null } | null;
  items?: TransferLine[];
  requester?: { fullName?: string | null } | null;
  notes?: string | null;
  approvalReview?: Review | null;
};

type HeldWriteOff = {
  id: string;
  status: string;
  kindLabel: string;
  qty: number;
  approvalReview: Review;
  product: { name: string };
  batch: { batchNo: string };
  requester: { fullName: string };
  requestReason?: string | null;
  note?: string | null;
};

function facts(rows: Array<[string, string | null | undefined]>) {
  return rows
    .filter((row): row is [string, string] => Boolean(row[1]))
    .map(([label, value]) => ({ label, value }));
}

/** Reads the document fresh from its module and returns how to decide it. */
export async function loadDecision(
  action: DecisionAction,
): Promise<LoadedDecision> {
  const { entityId: id, branchId } = action;
  const enc = encodeURIComponent(id);
  switch (action.kind) {
    case "sale_refund.approve": {
      const refund = await get<RefundRequest>(
        `/sales/refund-requests/${enc}`,
        branchId,
      );
      if (refund.status !== "prepared" || !refund.approvalReview)
        noLongerWaiting();
      const review = refund.approvalReview;
      return {
        kind: action.kind,
        subject: `Refund ${refund.requestNumber}`,
        facts: facts([
          ["Sale", refund.invoiceNo],
          ["Amount", `Rs ${refund.amount}`],
          ["Asked by", refund.requester?.fullName],
          ["Reason", refund.reason],
        ]),
        rejectNeedsReason: false,
        canReject: true,
        rejectLabel: "Decline refund",
        href: `/sales?request=${enc}`,
        approve: async () => {
          await post(`/sales/refund-requests/${enc}/approve`, branchId, {
            approvalId: approvalIdFor(id, review),
            ...review,
          });
          return `${refund.requestNumber} approved. The refund is waiting at the counter.`;
        },
        reject: async () => {
          await post(`/sales/refund-requests/${enc}/cancel`, branchId);
          return `${refund.requestNumber} declined. Nothing was refunded.`;
        },
      };
    }
    case "purchase_order.approve": {
      const po = await get<PurchaseOrder>(
        `/purchasing/purchase-orders/${enc}`,
        branchId,
      );
      if (po.status !== "pending_approval") noLongerWaiting();
      const label = po.poNumber ?? "purchase order";
      return {
        kind: action.kind,
        subject: `Purchase order ${label}`,
        facts: facts([
          ["Supplier", po.supplier?.name],
          ["Total", purchaseOrderTotal(po) ?? (po.items?.length ? "Hidden (no cost access)" : null)],
          [
            `Lines (${po.items?.length ?? 0})`,
            topLines((po.items ?? []).map((item) => ({ name: item.product?.name, qty: item.orderedQty }))),
          ],
          ["Expected", po.expectedOn ? formatDisplayDate(po.expectedOn) : null],
        ]),
        rejectNeedsReason: false,
        canReject: true,
        rejectLabel: "Reject order",
        href: `/purchasing?po=${enc}`,
        approve: async () => {
          // N1 review S10: refused if the order changed after this dialog read it.
          await post(
            `/purchasing/purchase-orders/${enc}/approve`,
            branchId,
            po.updatedAt ? { expectedUpdatedAt: po.updatedAt } : undefined,
          );
          return `${label} approved.`;
        },
        reject: async () => {
          await post(`/purchasing/purchase-orders/${enc}/reject`, branchId);
          return `${label} rejected.`;
        },
      };
    }
    case "transfer.approve": {
      const transfer = await get<Transfer>(`/transfers/${enc}`, branchId);
      const review = transfer.approvalReview;
      // Waiting = requested, or approved but its approval was revoked; the review is only
      // offered while a decision is due.
      if (!["requested", "approved"].includes(transfer.status) || !review)
        noLongerWaiting();
      const label = transfer.transferNumber ?? "transfer";
      return {
        kind: action.kind,
        subject: `Transfer ${label}`,
        facts: facts([
          ["From", transfer.fromBranch?.name],
          ["To", transfer.toBranch?.name],
          [
            `Items (${transfer.items?.length ?? 0})`,
            topLines(
              (transfer.items ?? []).map((item) => ({
                name: item.product?.name,
                qty: item.requestedQty ?? item.qty,
              })),
            ),
          ],
          ["Asked by", transfer.requester?.fullName],
          ["Note", transfer.notes],
        ]),
        rejectNeedsReason: false,
        canReject: transfer.status === "requested",
        rejectLabel: "Reject transfer",
        href: `/transfers?transfer=${enc}`,
        approve: async () => {
          await post(`/transfers/${enc}/approve`, branchId, {
            approvalId: approvalIdFor(id, review),
            ...review,
          });
          return `${label} approved. Stock is held for it until it is sent.`;
        },
        reject: async () => {
          await post(`/transfers/${enc}/reject`, branchId);
          return `${label} rejected.`;
        },
      };
    }
    case "held_adjustment.approve": {
      const rows = await get<HeldWriteOff[]>(
        "/inventory/held-adjustments",
        branchId,
      );
      const row = rows.find((candidate) => candidate.id === id);
      if (!row || row.status !== "awaiting_approval") noLongerWaiting();
      const subject = `Write-off of ${row.qty} × ${row.product.name}`;
      return {
        kind: action.kind,
        subject,
        facts: facts([
          ["What happened", row.kindLabel],
          ["Batch", row.batch.batchNo],
          ["Asked by", row.requester.fullName],
          ["Reason", row.requestReason ?? row.note],
        ]),
        rejectNeedsReason: true,
        canReject: true,
        rejectLabel: "Reject write-off",
        href: `/inventory?heldAdjustment=${enc}`,
        approve: async () => {
          await post(`/inventory/held-adjustments/${enc}/accept`, branchId, {
            approvalId: approvalIdFor(id, row.approvalReview),
            ...row.approvalReview,
          });
          return "Write-off approved. Stock changes only when it is posted.";
        },
        reject: async (reason: string) => {
          await post(`/inventory/held-adjustments/${enc}/reject`, branchId, {
            reason,
          });
          return `Write-off rejected; ${row.requester.fullName} has been told why.`;
        },
      };
    }
  }
}
