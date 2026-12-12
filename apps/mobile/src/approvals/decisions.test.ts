import type { ApiClient } from "../api/client";
import {
  createApprovalIds,
  entityIdOf,
  loadDecision,
  methodWords,
  NoLongerWaitingError,
  purchaseOrderTotal,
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
});
