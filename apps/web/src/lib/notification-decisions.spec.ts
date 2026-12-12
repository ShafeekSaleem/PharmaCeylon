import { apiJson } from "./auth-client";
import { loadDecision, purchaseOrderTotal, topLines } from "./notification-decisions";
import type { DecisionAction } from "./notifications-client";

jest.mock("./auth-client", () => ({ apiJson: jest.fn() }));
const api = apiJson as jest.Mock;

const review = { expectedVersion: 3, expectedDigest: "d".repeat(64) };
const action = (
  kind: DecisionAction["kind"],
  type: "approve" | "reject" = "approve",
): DecisionAction => ({
  type,
  kind,
  entityId: "doc-1",
  branchId: "branch-2",
});

beforeEach(() => {
  api.mockReset();
  if (!globalThis.crypto?.randomUUID) {
    Object.defineProperty(globalThis, "crypto", {
      value: { randomUUID: () => "uuid-1" },
      configurable: true,
    });
  }
});

function lastCall() {
  const [path, init] = api.mock.calls[api.mock.calls.length - 1];
  return { path, init, body: init?.body ? JSON.parse(init.body) : undefined };
}

it("approves a refund through the Sales route with the evidence it read, on the refund's branch", async () => {
  api.mockResolvedValueOnce({
    id: "doc-1",
    requestNumber: "RF-0012",
    invoiceNo: "INV-10482",
    status: "prepared",
    amount: "4850.00",
    reason: "Wrong strength",
    approvalReview: review,
    requester: { fullName: "Nimal" },
  });
  const decision = await loadDecision(action("sale_refund.approve"));
  expect(api).toHaveBeenCalledWith("/sales/refund-requests/doc-1", {
    headers: { "x-branch-id": "branch-2" },
  });
  expect(decision.facts.map((f) => f.label)).toEqual([
    "Sale",
    "Amount",
    "Asked by",
    "Reason",
  ]);

  api.mockResolvedValueOnce({});
  await expect(decision.approve()).resolves.toMatch("RF-0012 approved");
  const { path, init, body } = lastCall();
  expect(path).toBe("/sales/refund-requests/doc-1/approve");
  expect(init.headers["x-branch-id"]).toBe("branch-2");
  expect(body).toEqual({ approvalId: expect.any(String), ...review });

  // A retried click on the same version reuses the approval id.
  api.mockResolvedValueOnce({});
  await decision.approve();
  expect(lastCall().body.approvalId).toBe(body.approvalId);
});

it("declines a refund with the module's cancel route", async () => {
  api.mockResolvedValueOnce({
    id: "doc-1",
    requestNumber: "RF-1",
    status: "prepared",
    amount: "1",
    reason: "x",
    approvalReview: review,
  });
  const decision = await loadDecision(action("sale_refund.approve", "reject"));
  api.mockResolvedValueOnce({});
  await decision.reject("");
  expect(lastCall().path).toBe("/sales/refund-requests/doc-1/cancel");
});

it("says so when the document is no longer waiting", async () => {
  api.mockResolvedValueOnce({
    id: "doc-1",
    poNumber: "PO-1",
    status: "issued",
  });
  await expect(loadDecision(action("purchase_order.approve"))).rejects.toThrow(
    "no longer waiting",
  );
});

it("approves and rejects a purchase order with the Purchasing routes", async () => {
  api.mockResolvedValueOnce({
    id: "doc-1",
    poNumber: "PO-0231",
    status: "pending_approval",
    supplier: { name: "Hemas" },
    updatedAt: "2026-12-12T08:00:00.000Z",
    items: [
      { product: { name: "Panadol" }, orderedQty: 10 },
      { product: { name: "Amoxil" }, orderedQty: 5 },
    ],
  });
  const decision = await loadDecision(action("purchase_order.approve"));
  expect(decision.facts).toEqual([
    { label: "Supplier", value: "Hemas" },
    { label: "Total", value: "Hidden (no cost access)" },
    { label: "Lines (2)", value: "Panadol × 10, Amoxil × 5" },
  ]);
  api.mockResolvedValue({});
  await decision.approve();
  expect(lastCall()).toMatchObject({
    path: "/purchasing/purchase-orders/doc-1/approve",
    body: { expectedUpdatedAt: "2026-12-12T08:00:00.000Z" },
  });
  await decision.reject("");
  expect(lastCall().path).toBe("/purchasing/purchase-orders/doc-1/reject");
});

it("sends a transfer's approval evidence, and only offers Reject while it is requested", async () => {
  api.mockResolvedValueOnce({
    id: "doc-1",
    transferNumber: "TR-0119",
    status: "requested",
    approvalReview: review,
    items: [],
  });
  const requested = await loadDecision(action("transfer.approve"));
  expect(requested.canReject).toBe(true);
  api.mockResolvedValueOnce({});
  await requested.approve();
  expect(lastCall()).toMatchObject({
    path: "/transfers/doc-1/approve",
    body: { approvalId: expect.any(String), ...review },
  });

  api.mockResolvedValueOnce({
    id: "doc-1",
    transferNumber: "TR-0119",
    status: "approved",
    approvalReview: review,
  });
  expect(
    (await loadDecision(action("transfer.approve", "reject"))).canReject,
  ).toBe(false);
});

it("accepts or rejects a write-off with a reason, read from the branch's held list", async () => {
  const row = {
    id: "doc-1",
    status: "awaiting_approval",
    kindLabel: "Expired",
    qty: 6,
    approvalReview: review,
    product: { name: "Panadol 500 mg" },
    batch: { batchNo: "PN2409" },
    requester: { fullName: "Sunil" },
  };
  api.mockResolvedValueOnce([{ ...row, id: "other" }, row]);
  const decision = await loadDecision(
    action("held_adjustment.approve", "reject"),
  );
  expect(decision.subject).toBe("Write-off of 6 × Panadol 500 mg");
  expect(decision.rejectNeedsReason).toBe(true);
  api.mockResolvedValue({});
  await decision.reject("Not expired, found the box");
  expect(lastCall()).toMatchObject({
    path: "/inventory/held-adjustments/doc-1/reject",
    body: { reason: "Not expired, found the box" },
  });
  await decision.approve();
  expect(lastCall()).toMatchObject({
    path: "/inventory/held-adjustments/doc-1/accept",
    body: { ...review },
  });
});

it("shows a purchase order's total when its costs are visible", () => {
  expect(
    purchaseOrderTotal({
      id: "po",
      status: "pending_approval",
      items: [{ unitCost: 100, orderedQty: 2 }],
    } as never),
  ).toMatch(/^Rs 200/);
  expect(topLines([{ name: "A", qty: 1 }, { name: "B" }, { name: "C" }, { name: "D" }])).toBe(
    "A × 1, B, C and 1 more",
  );
});
