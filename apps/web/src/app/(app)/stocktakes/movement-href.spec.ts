import { movementHref } from "./utils";

const ref = (referenceType: string) => ({
  id: "m1",
  movementType: "out",
  referenceType,
  referenceId: "ref-1",
  qtyDelta: -1,
  reason: null,
  occurredAt: "2026-12-07T00:00:00.000Z",
});

it("opens a sale on the Sales page rather than the web till (W2 #64)", () => {
  expect(movementHref(ref("sale"))).toBe("/sales?sale=ref-1");
});

it("sends a supplier return to Purchasing and a customer refund to Returns", () => {
  expect(movementHref(ref("supplier_return"))).toBe("/purchasing/supplier-returns?return=ref-1");
  expect(movementHref(ref("customer_return"))).toBe("/returns");
});

it("keeps the other movement links", () => {
  expect(movementHref(ref("transfer"))).toBe("/transfers");
  expect(movementHref(ref("unknown"))).toBeNull();
});
