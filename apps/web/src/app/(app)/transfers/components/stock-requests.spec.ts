import type { StockRequestView } from "@pharmaceylon/shared";
import { linesForRequest } from "./create-transfer-modal";
import { visibleRequests } from "./stock-requests-panel";

const request = (over: Partial<StockRequestView> = {}): StockRequestView => ({
  id: "r1",
  status: "open",
  qty: 20,
  neededBy: null,
  note: null,
  requestedAt: "2026-12-07T04:00:00.000Z",
  decidedAt: null,
  declineReason: null,
  product: { id: "p1", sku: "AGO", name: "AGOMIDE 40MG" },
  fromBranch: { id: "b1", name: "Colombo — Main" },
  toBranch: { id: "b2", name: "Kandy" },
  requester: { id: "u1", fullName: "Nimal P." },
  decider: null,
  transfer: null,
  ...over,
});

describe("sending on another branch's request (#205 Phase 4)", () => {
  it("fills batches of the product asked for, earliest expiry first, up to the quantity", () => {
    const lines = linesForRequest(request(), [
      { id: "late", productId: "p1", availableQty: 30, expiryDate: "2028-01-01" },
      { id: "other", productId: "p9", availableQty: 99, expiryDate: "2026-12-30" },
      { id: "soon", productId: "p1", availableQty: 12, expiryDate: "2027-02-01" },
      { id: "empty", productId: "p1", availableQty: 0, expiryDate: "2026-12-20" },
    ]);
    expect(lines).toEqual([
      { productId: "p1", batchId: "soon", qty: 12 },
      { productId: "p1", batchId: "late", qty: 8 },
    ]);
  });

  it("sends what it can when the branch holds less than was asked", () => {
    const lines = linesForRequest(request({ qty: 50 }), [
      { id: "only", productId: "p1", availableQty: 7, expiryDate: "2027-05-01" },
    ]);
    expect(lines).toEqual([{ productId: "p1", batchId: "only", qty: 7 }]);
  });

  it("lists open requests, and refusals only to the branch that asked", () => {
    const rows = [
      request({ id: "open" }),
      request({ id: "declined", status: "declined", declineReason: "Low too" }),
      request({ id: "sent", status: "sent" }),
    ];
    expect(visibleRequests(rows, "in").map((r) => r.id)).toEqual(["open", "declined"]);
    expect(visibleRequests(rows, "out").map((r) => r.id)).toEqual(["open"]);
  });
});
