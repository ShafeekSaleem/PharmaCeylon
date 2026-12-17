import type { ApiClient } from "../api/client";
import {
  createApprovalIds,
  entityIdOf,
  heldDeliveryReasons,
  loadDecision,
  methodWords,
  NoLongerWaitingError,
  purchaseOrderTotal,
  purposeText,
  stocktakeBlocker,
} from "./decisions";

const review = { expectedVersion: 3, expectedDigest: "abc" };

function fakeClient(document: unknown) {
  const get = jest.fn().mockResolvedValue(document);
  const post = jest.fn().mockResolvedValue({});
  return { client: { get, post } as unknown as ApiClient, get, post };
}

const approvalIdFor = () => "approval-1";

describe("Approval decisions (M2 #398 Phase 3)", () => {
  it("reads the document id from a Daily work item id", () => {
    expect(entityIdOf("po:123")).toBe("123");
    expect(entityIdOf("plain")).toBe("plain");
  });

  it("keeps one approval id per document version, so a retry can't approve twice", () => {
    let n = 0;
    const idFor = createApprovalIds(() => `id-${++n}`);
    expect(idFor("doc", review)).toBe("id-1");
    expect(idFor("doc", review)).toBe("id-1");
    expect(idFor("doc", { ...review, expectedVersion: 4 })).toBe("id-2");
  });

  it("writes payment methods in words", () => {
    expect(methodWords("store_credit")).toBe("Store credit");
    expect(methodWords(null)).toBeNull();
  });

  it("works out a purchase order total as the web does, and hides it without cost access", () => {
    expect(
      purchaseOrderTotal(
        [{ orderedQty: 10, unitCost: "100", discountPercent: 10, taxPercent: 10 }],
        "50",
      ),
    ).toBeCloseTo(1040);
    expect(purchaseOrderTotal([{ orderedQty: 1, unitCost: null }], 0)).toBeNull();
    expect(purchaseOrderTotal([], 0)).toBeNull();
  });

  it("approves a refund with its review and a stable approval id", async () => {
    const { client, get, post } = fakeClient({
      id: "r1",
      requestNumber: "RF-0012",
      invoiceNo: "INV-9",
      status: "prepared",
      amount: "1500",
      reason: " Damaged ",
      approvalReview: review,
      requester: { id: "u2", fullName: "Nimal Perera" },
      lines: [{ productName: "Amoxil 250mg", qty: 2 }],
    });
    const decision = await loadDecision(
      { client, approvalIdFor },
      { kind: "sale_refund.approve", entityId: "r1", branchId: "b1" },
    );
    expect(get).toHaveBeenCalledWith("/sales/refund-requests/r1", {
      branchId: "b1",
      signal: undefined,
    });
    expect(decision.reference).toBe("RF-0012");
    expect(decision.reason).toBe("Damaged");
    expect(decision.lines).toEqual(["Amoxil 250mg × 2"]);
    expect(decision.raisedBy).toEqual({ id: "u2", name: "Nimal Perera" });

    await decision.approve();
    expect(post).toHaveBeenCalledWith(
      "/sales/refund-requests/r1/approve",
      { approvalId: "approval-1", ...review },
      { branchId: "b1" },
    );
    await decision.reject("Not needed");
    expect(post).toHaveBeenLastCalledWith(
      "/sales/refund-requests/r1/cancel",
      { reason: "Not needed" },
      { branchId: "b1" },
    );
  });

  it("sends the order's last change with a purchase order approval", async () => {
    const { client, post } = fakeClient({
      id: "p1",
      poNumber: "PO-0031",
      status: "pending_approval",
      updatedAt: "2026-12-12T08:00:00.000Z",
      items: [{ orderedQty: 2, unitCost: 10, product: { name: "Panadol" } }],
    });
    const decision = await loadDecision(
      { client, approvalIdFor },
      { kind: "purchase_order.approve", entityId: "p1", branchId: "b1" },
    );
    await decision.approve();
    expect(post).toHaveBeenCalledWith(
      "/purchasing/purchase-orders/p1/approve",
      { expectedUpdatedAt: "2026-12-12T08:00:00.000Z" },
      { branchId: "b1" },
    );
    await decision.reject(null);
    expect(post).toHaveBeenLastCalledWith("/purchasing/purchase-orders/p1/reject", undefined, {
      branchId: "b1",
    });
  });

  it("offers Reject on a transfer only while it is still requested", async () => {
    const { client } = fakeClient({ id: "t1", status: "approved", approvalReview: review });
    const decision = await loadDecision(
      { client, approvalIdFor },
      { kind: "transfer.approve", entityId: "t1", branchId: "b1" },
    );
    expect(decision.canReject).toBe(false);
  });

  it("finds a write-off in the held list and always sends a reason on reject", async () => {
    const { client, post } = fakeClient([
      {
        id: "w1",
        status: "awaiting_approval",
        kindLabel: "Expired",
        qty: 12,
        approvalReview: review,
        product: { name: "Amoxil 250mg" },
        batch: { batchNo: "B7" },
        requester: { id: "u3", fullName: "Kumari" },
      },
    ]);
    const decision = await loadDecision(
      { client, approvalIdFor },
      { kind: "held_adjustment.approve", entityId: "w1", branchId: "b1" },
    );
    expect(decision.subject).toBe("Write-off of 12 × Amoxil 250mg");
    expect(decision.rejectNeedsReason).toBe(true);
    await decision.reject(null);
    expect(post).toHaveBeenCalledWith(
      "/inventory/held-adjustments/w1/reject",
      { reason: "" },
      { branchId: "b1" },
    );
  });

  it("says when something is no longer waiting", async () => {
    const { client } = fakeClient({ id: "p1", status: "issued" });
    await expect(
      loadDecision(
        { client, approvalIdFor },
        { kind: "purchase_order.approve", entityId: "p1", branchId: "b1" },
      ),
    ).rejects.toBeInstanceOf(NoLongerWaitingError);
  });

  it("approves a cash payout with its review, and cancels it without a reason", async () => {
    const { client, get, post } = fakeClient({
      id: "s1",
      payoutNumber: "SCP-0004",
      status: "prepared",
      supplier: { name: "Hemas" },
      purchaseOrder: { poNumber: "PO-0031" },
      amount: "12500.00",
      paidOn: "2026-12-14",
      approvalReview: review,
      requester: { id: "u2", fullName: "Nimal" },
      requestedAt: "2026-12-14T08:00:00.000Z",
    });
    const decision = await loadDecision(
      { client, approvalIdFor },
      { kind: "supplier_cash_payout.approve", entityId: "s1", branchId: "b1" },
    );
    expect(get).toHaveBeenCalledWith("/purchasing/cash-payouts/s1", {
      branchId: "b1",
      signal: undefined,
    });
    expect(decision.subject).toBe("Cash payout to Hemas");
    expect(decision.raisedBy).toEqual({ id: "u2", name: "Nimal" });
    expect(decision.facts.map((fact) => fact.label)).toEqual([
      "Supplier",
      "Purchase order",
      "Paid on",
    ]);
    expect(decision.rejectConfirm?.action).toBe("Cancel payout");
    await decision.approve();
    expect(post).toHaveBeenCalledWith(
      "/purchasing/cash-payouts/s1/approve",
      { approvalId: "approval-1", ...review },
      { branchId: "b1" },
    );
    await expect(decision.reject("ignored")).resolves.toBe(
      "SCP-0004 cancelled. No money was paid.",
    );
    expect(post).toHaveBeenLastCalledWith("/purchasing/cash-payouts/s1/cancel", undefined, {
      branchId: "b1",
    });
  });

  it("treats an approved payout as no longer waiting", async () => {
    const { client } = fakeClient({
      id: "s1",
      status: "approved",
      approvalReview: review,
    });
    await expect(
      loadDecision(
        { client, approvalIdFor },
        {
          kind: "supplier_cash_payout.approve",
          entityId: "s1",
          branchId: "b1",
        },
      ),
    ).rejects.toBeInstanceOf(NoLongerWaitingError);
  });

  const stocktakeLines = [
    {
      countedQty: 10,
      adjustedVariance: 0,
      countStatus: "counted",
      product: { name: "Panadol" },
      batch: { batchNo: "P1" },
    },
    {
      countedQty: 7,
      adjustedVariance: -3,
      countStatus: "counted",
      reviewReason: "Broken strips",
      product: { name: "Amoxil 250mg" },
      batch: { batchNo: "A2" },
    },
  ];

  it("approves a reviewed stocktake and lists only the lines that differ", async () => {
    const { client, post } = fakeClient({
      id: "k1",
      stocktakeNumber: "ST-0009",
      status: "under_review",
      title: "Front shelves",
      counter: { id: "u4", fullName: "Sunil" },
      submittedAt: "2026-12-14T07:00:00.000Z",
      approvalReview: review,
      selfApprovalBlocked: false,
      lines: stocktakeLines,
      lineCount: 2,
      varianceLineCount: 1,
      varianceValueApprox: -450,
    });
    const decision = await loadDecision(
      { client, approvalIdFor },
      { kind: "stocktake.approve", entityId: "k1", branchId: "b1" },
    );
    expect(decision.lines).toEqual(["Amoxil 250mg (A2) -3: Broken strips"]);
    expect(decision.raisedBy).toEqual({ id: "u4", name: "Sunil" });
    expect(decision.canReject).toBe(false);
    expect(decision.waitsOnWeb).toBeUndefined();
    expect(decision.selfBlocked).toBe(false);
    await decision.approve();
    expect(post).toHaveBeenCalledWith(
      "/stocktakes/k1/approve",
      { approvalId: "approval-1", ...review },
      { branchId: "b1" },
    );
  });

  it("sends a stocktake to the web until its review is ready", async () => {
    const { client, post } = fakeClient({
      id: "k2",
      status: "submitted",
      approvalReview: null,
      selfApprovalBlocked: true,
      lines: stocktakeLines,
    });
    const decision = await loadDecision(
      { client, approvalIdFor },
      { kind: "stocktake.approve", entityId: "k2", branchId: "b1" },
    );
    expect(decision.waitsOnWeb).toMatch(/Start the review on the web/);
    expect(decision.selfBlocked).toBe(true);
    await expect(decision.approve()).rejects.toBeInstanceOf(NoLongerWaitingError);
    expect(post).not.toHaveBeenCalled();
  });

  it("says what is left before a stocktake can be approved", () => {
    const counted = {
      countedQty: 5,
      adjustedVariance: 0,
      countStatus: "counted",
    };
    expect(stocktakeBlocker({ status: "under_review", lines: [counted] })).toBeNull();
    expect(
      stocktakeBlocker({
        status: "under_review",
        lines: [{ ...counted, countedQty: null }],
      }),
    ).toMatch(/not counted/);
    expect(
      stocktakeBlocker({
        status: "under_review",
        lines: [{ ...counted, countStatus: "recount_requested" }],
      }),
    ).toMatch(/recount/);
    expect(
      stocktakeBlocker({
        status: "under_review",
        lines: [{ ...counted, adjustedVariance: 2, reviewReason: " " }],
      }),
    ).toMatch(/reason/);
  });

  it("finds a held delivery in the waiting list and needs a reason to reject it", async () => {
    const { client, get, post } = fakeClient([
      {
        id: "d1",
        status: "awaiting_approval",
        approvalReview: review,
        reasons: ["over_delivery", "price_variance"],
        detail: "Two extra boxes",
        requester: { id: "u5", fullName: "Ruwan" },
        purchaseOrder: {
          id: "p9",
          poNumber: "PO-0040",
          supplier: { name: "Hemas" },
        },
        delivery: { lines: [{}, {}], supplierDeliveryNote: "DN-77" },
      },
    ]);
    const decision = await loadDecision(
      { client, approvalIdFor },
      { kind: "held_delivery.approve", entityId: "d1", branchId: "b1" },
    );
    expect(get).toHaveBeenCalledWith("/purchasing/held-deliveries?status=awaiting_approval", {
      branchId: "b1",
      signal: undefined,
    });
    expect(decision.subject).toBe("Held delivery for PO-0040");
    expect(decision.href).toBe("/purchasing?po=p9&held=d1");
    expect(decision.rejectNeedsReason).toBe(true);
    expect(decision.facts[0]).toEqual({
      label: "Why it was held",
      value: "More than ordered · Above the agreed price",
    });
    await decision.approve();
    expect(post).toHaveBeenCalledWith(
      "/purchasing/held-deliveries/d1/accept",
      { approvalId: "approval-1", ...review },
      { branchId: "b1" },
    );
    await decision.reject("Not needed");
    expect(post).toHaveBeenLastCalledWith(
      "/purchasing/held-deliveries/d1/reject",
      { reason: "Not needed" },
      { branchId: "b1" },
    );
  });

  it("names why a delivery was held", () => {
    expect(heldDeliveryReasons(["over_delivery"])).toBe("More than ordered");
    expect(heldDeliveryReasons([])).toBeNull();
  });
});

describe("purposeText", () => {
  it("names the purpose a phone order was raised for", () => {
    expect(purposeText("restock_low_stock", null)).toBe("Restock low stock");
    expect(purposeText("other", "  Clinic order ")).toBe("Clinic order");
    expect(purposeText("other", "")).toBe("Other");
    expect(purposeText(null, null)).toBeNull();
    expect(purposeText("something_else", null)).toBeNull();
  });
});
