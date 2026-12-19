import { ApiError } from "@pharmaceylon/shared";
import type { ApiClient } from "../api/client";
import { isDecisionKind, KIND_WORDS, loadDecision, NoLongerWaitingError } from "./decisions";
import { decisionErrorMessage } from "./presentation";
import { preparedExceptions, preparedLineUnits } from "./more-decisions";

const review = { expectedVersion: 2, expectedDigest: "d".repeat(64) };
const approvalIdFor = () => "approval-1";

/** A client whose GETs answer by path, so a decision that reads twice gets both. */
function fakeClient(byPath: Record<string, unknown>) {
  const get = jest.fn((path: string) => {
    if (path in byPath) return Promise.resolve(byPath[path]);
    return Promise.reject(new ApiError("Not found", 404, { statusCode: 404 }));
  });
  const post = jest.fn().mockResolvedValue({});
  return { client: { get, post } as unknown as ApiClient, get, post };
}

const supplierReturn = {
  id: "r1",
  returnNumber: "RTN-0007",
  type: "supplier",
  status: "pending_approval",
  reason: " Short expiry ",
  amount: "4200.00",
  requestedBy: "u2",
  createdAt: "2026-12-18T08:00:00.000Z",
  updatedAt: "2026-12-18T09:00:00.000Z",
  approvalReview: review,
  supplier: { name: "Hemas" },
  purchaseOrder: { poNumber: "PO-0031" },
  goodsReceipt: { grnNumber: "GRN-0012" },
  requester: { id: "u2", fullName: "Nimal Perera" },
  items: [{ qty: 20, product: { name: "Amoxil 250mg" }, batch: { batchNo: "B7" } }],
};

describe("Supplier returns on the phone (Phase 2 item 6)", () => {
  it("is a phone decision with its own words", () => {
    expect(isDecisionKind("goods_return.approve")).toBe(true);
    expect(KIND_WORDS["goods_return.approve"]).toMatchObject({
      label: "Supplier return",
      icon: "corner-up-left",
    });
  });

  it("reads the return fresh and approves it with its review and a stable approval id", async () => {
    const { client, get, post } = fakeClient({ "/returns/r1": supplierReturn });
    const decision = await loadDecision(
      { client, approvalIdFor },
      { kind: "goods_return.approve", entityId: "r1", branchId: "b1" },
    );
    expect(get).toHaveBeenCalledWith("/returns/r1", { branchId: "b1", signal: undefined });
    expect(decision.reference).toBe("RTN-0007");
    expect(decision.subject).toBe("Return to Hemas");
    expect(decision.amount).toEqual({
      label: "Return value",
      value: expect.stringContaining("4,200"),
    });
    expect(decision.reason).toBe("Short expiry");
    expect(decision.raisedBy).toEqual({ id: "u2", name: "Nimal Perera" });
    expect(decision.lines).toEqual(["Amoxil 250mg × 20 · batch B7"]);
    expect(decision.facts).toEqual([
      { label: "Supplier", value: "Hemas" },
      { label: "Purchase order", value: "PO-0031" },
      { label: "Delivery", value: "GRN-0012" },
    ]);
    // Approving moves nothing: the counter sends the goods back.
    expect(decision.next).toMatch(/counter can send the goods back/);
    expect(decision.href).toBe("/returns?return=r1");

    await expect(decision.approve()).resolves.toMatch(/RTN-0007 approved/);
    expect(post).toHaveBeenCalledWith(
      "/returns/r1/approve",
      { approvalId: "approval-1", ...review },
      { branchId: "b1" },
    );
  });

  it("rejects with a confirm and no reason, as the module takes none", async () => {
    const { client, post } = fakeClient({ "/returns/r1": supplierReturn });
    const decision = await loadDecision(
      { client, approvalIdFor },
      { kind: "goods_return.approve", entityId: "r1", branchId: "b1" },
    );
    expect(decision.canReject).toBe(true);
    expect(decision.rejectNeedsReason).toBe(false);
    expect(decision.rejectConfirm?.action).toBe("Reject return");
    await expect(decision.reject(null)).resolves.toMatch(/RTN-0007 rejected/);
    expect(post).toHaveBeenCalledWith("/returns/r1/reject", undefined, { branchId: "b1" });
  });

  it("is no longer waiting once approved, rejected or without a review", async () => {
    for (const row of [
      { ...supplierReturn, status: "awaiting_logistics" },
      { ...supplierReturn, status: "rejected" },
      { ...supplierReturn, approvalReview: null },
      { ...supplierReturn, type: "customer" },
    ]) {
      const { client } = fakeClient({ "/returns/r1": row });
      await expect(
        loadDecision(
          { client, approvalIdFor },
          { kind: "goods_return.approve", entityId: "r1", branchId: "b1" },
        ),
      ).rejects.toBeInstanceOf(NoLongerWaitingError);
    }
  });

  it("shows the server's self-approval refusal as it comes back", async () => {
    const { client, post } = fakeClient({ "/returns/r1": supplierReturn });
    const words =
      "You raised this goods return, and your role can't approve its own requests. Ask another approver.";
    post.mockRejectedValueOnce(new ApiError(words, 403, { statusCode: 403, message: words }));
    const decision = await loadDecision(
      { client, approvalIdFor },
      { kind: "goods_return.approve", entityId: "r1", branchId: "b1" },
    );
    const error = await decision.approve().catch((e: unknown) => e);
    expect(decisionErrorMessage(error)).toBe(words);
  });
});

const prepared = {
  id: "p1",
  purchaseOrderId: "po1",
  purchaseOrder: { id: "po1", poNumber: "PO-0042", supplier: { name: "Global Pharma" } },
  status: "draft",
  orderOpen: true,
  notes: " From the delivery note ",
  approvalReview: review,
  preparedBy: { id: "u3", fullName: "Kumari" },
  preparedAt: "2026-12-18T07:00:00.000Z",
  selfApprovalBlocked: false,
  delivery: {
    supplierDeliveryNote: "DN-778",
    acceptOverDelivery: true,
    lines: [
      {
        productId: "prod-1",
        batchNo: "B9",
        expiryDate: "2027-06-30T00:00:00.000Z",
        receivedQty: 200,
        freeQty: 10,
      },
      {
        productId: "prod-2",
        batchNo: "C1",
        expiryDate: "2027-01-31",
        packs: 3,
        unitsPerPack: 10,
        rejectedQty: 2,
      },
    ],
  },
};

const order = {
  id: "po1",
  items: [
    { productId: "prod-1", product: { name: "Panadol 500mg" } },
    { productId: "prod-2", product: { name: "Amoxil 250mg" } },
  ],
};

const LIST = "/purchasing/prepared-receipts?status=draft";

describe("Prepared deliveries on the phone (Phase 2 item 6)", () => {
  it("is a phone decision with its own words", () => {
    expect(isDecisionKind("prepared_receipt.approve")).toBe(true);
    expect(KIND_WORDS["prepared_receipt.approve"].label).toBe("Prepared delivery");
  });

  it("counts units and names the exceptions as the web does", () => {
    expect(preparedLineUnits({ receivedQty: 5, packs: 9 })).toBe(5);
    expect(preparedLineUnits({ packs: 3, unitsPerPack: 10 })).toBe(30);
    expect(preparedLineUnits({ packs: 2, unitsPerPack: 0 })).toBe(2);
    expect(preparedExceptions({ acceptOverDelivery: true, acceptPriceVariance: true })).toBe(
      "More than ordered · A higher price",
    );
    expect(preparedExceptions({})).toBeNull();
  });

  it("finds it in the waiting list, names its lines from the order and approves it", async () => {
    const { client, get, post } = fakeClient({
      [LIST]: [prepared],
      "/purchasing/purchase-orders/po1": order,
    });
    const decision = await loadDecision(
      { client, approvalIdFor },
      { kind: "prepared_receipt.approve", entityId: "p1", branchId: "b1" },
    );
    expect(get).toHaveBeenCalledWith(LIST, { branchId: "b1", signal: undefined });
    expect(decision.subject).toBe("Prepared delivery for PO-0042");
    expect(decision.raisedBy).toEqual({ id: "u3", name: "Kumari" });
    expect(decision.reason).toBe("From the delivery note");
    expect(decision.lines[0]).toMatch(/^Panadol 500mg × 200 · batch B9 · 10 free · expires /);
    expect(decision.lines[1]).toMatch(/^Amoxil 250mg × 30 · batch C1 · 2 damaged · expires /);
    expect(decision.facts).toEqual([
      { label: "Supplier", value: "Global Pharma" },
      { label: "Delivery note", value: "DN-778" },
      { label: "Also accepts", value: "More than ordered" },
    ]);
    expect(decision.selfBlocked).toBe(false);
    expect(decision.waitsOnWeb).toBeUndefined();
    // Approving is a decision; receiving stays at the counter.
    expect(decision.next).toMatch(/counter receives it when the goods arrive/);

    await expect(decision.approve()).resolves.toMatch(/PO-0042 approved/);
    expect(post).toHaveBeenCalledWith(
      "/purchasing/prepared-receipts/p1/approve",
      { approvalId: "approval-1", ...review },
      { branchId: "b1" },
    );
  });

  it("needs a reason to cancel, as the module does", async () => {
    const { client, post } = fakeClient({
      [LIST]: [prepared],
      "/purchasing/purchase-orders/po1": order,
    });
    const decision = await loadDecision(
      { client, approvalIdFor },
      { kind: "prepared_receipt.approve", entityId: "p1", branchId: "b1" },
    );
    expect(decision.rejectNeedsReason).toBe(true);
    expect(decision.rejectConfirm).toBeUndefined();
    await decision.reject("Not needed");
    expect(post).toHaveBeenCalledWith(
      "/purchasing/prepared-receipts/p1/cancel",
      { reason: "Not needed" },
      { branchId: "b1" },
    );
  });

  it("still opens when the order can't be read, without names", async () => {
    const { client } = fakeClient({ [LIST]: [prepared] });
    const decision = await loadDecision(
      { client, approvalIdFor },
      { kind: "prepared_receipt.approve", entityId: "p1", branchId: "b1" },
    );
    expect(decision.lines[0]).toMatch(/^Item × 200/);
  });

  it("passes on the server's self-approval flag", async () => {
    const { client } = fakeClient({
      [LIST]: [{ ...prepared, selfApprovalBlocked: true }],
      "/purchasing/purchase-orders/po1": order,
    });
    const decision = await loadDecision(
      { client, approvalIdFor },
      { kind: "prepared_receipt.approve", entityId: "p1", branchId: "b1" },
    );
    expect(decision.selfBlocked).toBe(true);
  });

  it("can only be cancelled once its order closed for receiving", async () => {
    const { client, post } = fakeClient({
      [LIST]: [{ ...prepared, orderOpen: false, approvalReview: null }],
      "/purchasing/purchase-orders/po1": order,
    });
    const decision = await loadDecision(
      { client, approvalIdFor },
      { kind: "prepared_receipt.approve", entityId: "p1", branchId: "b1" },
    );
    expect(decision.waitsOnWeb).toMatch(/can only be cancelled/);
    expect(decision.canReject).toBe(true);
    await expect(decision.approve()).rejects.toBeInstanceOf(NoLongerWaitingError);
    expect(post).not.toHaveBeenCalled();
  });

  it("is no longer waiting once it left the list", async () => {
    const { client } = fakeClient({ [LIST]: [] });
    await expect(
      loadDecision(
        { client, approvalIdFor },
        { kind: "prepared_receipt.approve", entityId: "p1", branchId: "b1" },
      ),
    ).rejects.toBeInstanceOf(NoLongerWaitingError);
  });
});
