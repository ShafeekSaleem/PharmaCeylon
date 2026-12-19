import type { ApiClient } from "../api/client";
import {
  firstNameOf,
  loadDecision,
  purchaseLineText,
  sendBackPrompt,
  sentBackText,
} from "./decisions";

function fakeClient(document: unknown) {
  const get = jest.fn().mockResolvedValue(document);
  const post = jest.fn().mockResolvedValue({});
  return { client: { get, post } as unknown as ApiClient, get, post };
}

const approvalIdFor = () => "approval-1";

const order = {
  id: "p1",
  poNumber: "PO-0031",
  status: "pending_approval",
  updatedAt: "2026-12-12T08:00:00.000Z",
  createdBy: "u1",
  creator: { fullName: "Nimal Perera" },
  supplier: { name: "Hemas" },
  items: [
    {
      orderedQty: 200,
      unitCost: "12.50",
      taxPercent: 18,
      product: { name: "Paracetamol 500mg" },
      lastPaid: { unitCost: "11.00" },
    },
  ],
};

describe("Decision details (phone Phase 2)", () => {
  it("shows a purchase order line's unit price, total and what was last paid", () => {
    expect(purchaseLineText(order.items[0]!)).toBe(
      "Paracetamol 500mg × 200 · LKR 12.50 each · LKR 2,500.00 · last paid LKR 11.00",
    );
    // The same price as last time says nothing extra; a discount comes off the line total.
    expect(
      purchaseLineText({
        orderedQty: 10,
        unitCost: 20,
        discountPercent: 10,
        product: { name: "Panadol" },
        lastPaid: { unitCost: "20.00" },
      }),
    ).toBe("Panadol × 10 · LKR 20.00 each · LKR 180.00");
  });

  it("keeps a line to name and quantity when costs are hidden", () => {
    expect(
      purchaseLineText({ orderedQty: 5, unitCost: null, product: { name: "Panadol" }, lastPaid: null }),
    ).toBe("Panadol × 5");
  });

  it("adds this month's spend with the supplier, hidden without cost access", async () => {
    const shown = await loadDecision(
      { client: fakeClient({ ...order, supplierSpendThisMonth: { amount: "45000.50" } }).client, approvalIdFor },
      { kind: "purchase_order.approve", entityId: "p1", branchId: "b1" },
    );
    expect(shown.facts).toContainEqual({
      label: "Spent with Hemas this month",
      value: "LKR 45,000.50",
    });
    const hidden = await loadDecision(
      { client: fakeClient({ ...order, supplierSpendThisMonth: null }).client, approvalIdFor },
      { kind: "purchase_order.approve", entityId: "p1", branchId: "b1" },
    );
    expect(hidden.facts).toContainEqual({
      label: "Spent with Hemas this month",
      value: "Hidden (no cost access)",
    });
  });

  it("leaves the new facts out when an older API doesn't send them", async () => {
    const decision = await loadDecision(
      { client: fakeClient(order).client, approvalIdFor },
      { kind: "purchase_order.approve", entityId: "p1", branchId: "b1" },
    );
    expect(decision.facts.map((fact) => fact.label)).toEqual(["Supplier"]);
  });

  it("shows a refund's sale date, days since and the counter's refunds this week", async () => {
    const refund = {
      id: "r1",
      requestNumber: "RF-0012",
      invoiceNo: "INV-9",
      status: "prepared",
      amount: "1500",
      reason: "Damaged",
      approvalReview: { expectedVersion: 1, expectedDigest: "d" },
      saleSoldAt: "2026-12-14T04:30:00.000Z",
      daysSinceSale: 5,
      counterRefundsThisWeek: 3,
    };
    const decision = await loadDecision(
      { client: fakeClient(refund).client, approvalIdFor },
      { kind: "sale_refund.approve", entityId: "r1", branchId: "b1" },
    );
    expect(decision.facts).toEqual(
      expect.arrayContaining([
        { label: "Sale date", value: "14 Dec 2026" },
        { label: "Days since sale", value: "5" },
        { label: "Refunds at this counter this week", value: "3" },
      ]),
    );
    const sameDay = await loadDecision(
      {
        client: fakeClient({ ...refund, daysSinceSale: 0, counterRefundsThisWeek: null }).client,
        approvalIdFor,
      },
      { kind: "sale_refund.approve", entityId: "r1", branchId: "b1" },
    );
    expect(sameDay.facts).toContainEqual({ label: "Days since sale", value: "Same day" });
    expect(sameDay.facts.map((fact) => fact.label)).not.toContain(
      "Refunds at this counter this week",
    );
  });
});

describe("Send back with a question (phone Phase 2)", () => {
  it("sends a purchase order back with the question and the order as it was read", async () => {
    const { client, post } = fakeClient(order);
    const decision = await loadDecision(
      { client, approvalIdFor },
      { kind: "purchase_order.approve", entityId: "p1", branchId: "b1" },
    );
    expect(decision.sendBack).toBeDefined();
    await expect(decision.sendBack!("Why 200 and not 100?")).resolves.toBe(
      "Sent back to Nimal with your question.",
    );
    expect(post).toHaveBeenCalledWith(
      "/purchasing/purchase-orders/p1/send-back",
      { question: "Why 200 and not 100?", expectedUpdatedAt: "2026-12-12T08:00:00.000Z" },
      { branchId: "b1" },
    );
  });

  it("shows the question and the answer when a sent back order comes back", async () => {
    const decision = await loadDecision(
      {
        client: fakeClient({
          ...order,
          sentBack: { question: "Why 200?", answer: "Two weeks of stock" },
        }).client,
        approvalIdFor,
      },
      { kind: "purchase_order.approve", entityId: "p1", branchId: "b1" },
    );
    expect(decision.facts).toEqual(
      expect.arrayContaining([
        { label: "Sent back with", value: "Why 200?" },
        { label: "Answer", value: "Two weeks of stock" },
      ]),
    );
  });

  it("offers no Send back on kinds that can't go back for changes", async () => {
    const decision = await loadDecision(
      {
        client: fakeClient({
          id: "t1",
          status: "requested",
          approvalReview: { expectedVersion: 1, expectedDigest: "d" },
        }).client,
        approvalIdFor,
      },
      { kind: "transfer.approve", entityId: "t1", branchId: "b1" },
    );
    expect(decision.sendBack).toBeUndefined();
  });

  it("asks and confirms in the raiser's first name", () => {
    expect(firstNameOf(" Nimal Perera ")).toBe("Nimal");
    expect(sendBackPrompt("Nimal Perera")).toBe("What do you want to ask Nimal?");
    expect(sendBackPrompt(null)).toBe("What do you want to ask?");
    expect(sentBackText(null)).toBe("Sent back with your question.");
  });
});
