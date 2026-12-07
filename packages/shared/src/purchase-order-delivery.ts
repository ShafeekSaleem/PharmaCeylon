/**
 * UI1 #205 Phase 4, Purchasing: a delivery that has arrived for an order but is not booked in yet.
 *
 * Two records carry one: a prepared receipt (made on the web from the supplier's delivery note,
 * posted later at the counter) and a held delivery (the counter tried to book it in and it went to
 * an approver). Either way the goods are at the branch and stock has not moved. The order list
 * shows such an order as "Delivered, not booked in", and its next step is "At the counter" once
 * the delivery is approved, because posting it is counter work.
 */

/** Prepared receipt statuses that still wait for the counter to post. */
export const OPEN_PREPARED_RECEIPT_STATUSES = ["draft", "approved"] as const;
/** Held delivery statuses that still wait for the counter to post. */
export const OPEN_HELD_DELIVERY_STATUSES = ["awaiting_approval", "approved"] as const;

export type PoWaitingDeliverySource = "prepared_receipt" | "held_delivery";

export type PoWaitingDelivery = {
  source: PoWaitingDeliverySource;
  /** The prepared receipt's or held delivery's id. */
  id: string;
  /**
   * `needs_approval`: someone who may approve purchase orders has to approve it on the web first.
   * `at_counter`: approved, waiting for the branch counter to post it.
   */
  state: "needs_approval" | "at_counter";
  /** When it was prepared at the web or held at the counter (ISO). */
  since: string;
};

type DateLike = Date | string;

function iso(value: DateLike): string {
  return typeof value === "string" ? value : value.toISOString();
}

/**
 * The one delivery an order list row should talk about, or null. A delivery already approved and
 * waiting at the counter wins over one still waiting for approval; within a state the oldest wins,
 * because it has waited longest.
 */
export function poWaitingDelivery(input: {
  preparedReceipts?: ReadonlyArray<{ id: string; status: string; preparedAt: DateLike }>;
  heldDeliveries?: ReadonlyArray<{ id: string; status: string; requestedAt: DateLike }>;
}): PoWaitingDelivery | null {
  const open: PoWaitingDelivery[] = [];
  for (const r of input.preparedReceipts ?? []) {
    if (!(OPEN_PREPARED_RECEIPT_STATUSES as readonly string[]).includes(r.status)) continue;
    open.push({
      source: "prepared_receipt",
      id: r.id,
      state: r.status === "approved" ? "at_counter" : "needs_approval",
      since: iso(r.preparedAt),
    });
  }
  for (const h of input.heldDeliveries ?? []) {
    if (!(OPEN_HELD_DELIVERY_STATUSES as readonly string[]).includes(h.status)) continue;
    open.push({
      source: "held_delivery",
      id: h.id,
      state: h.status === "approved" ? "at_counter" : "needs_approval",
      since: iso(h.requestedAt),
    });
  }
  if (open.length === 0) return null;
  const rank = (d: PoWaitingDelivery) => (d.state === "at_counter" ? 0 : 1);
  open.sort((a, b) => rank(a) - rank(b) || a.since.localeCompare(b.since));
  return open[0];
}

/** PO statuses a waiting delivery can belong to: only orders still with the supplier. */
export const PO_STATUSES_WITH_DELIVERIES = ["issued", "partially_received"] as const;
