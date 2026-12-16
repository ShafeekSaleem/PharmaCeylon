import type { StockRequestView } from "@pharmaceylon/shared";
import {
  askableBranches,
  askedText,
  askQtyHint,
  askQtyProblem,
  askSentText,
  openAskFor,
  suggestedAskQty,
} from "./ask";

const request = (over: Partial<StockRequestView> = {}): StockRequestView => ({
  id: "r1",
  status: "open",
  qty: 20,
  neededBy: null,
  note: null,
  requestedAt: "2026-12-16T04:30:00.000Z",
  decidedAt: null,
  declineReason: null,
  product: { id: "p1", sku: "AMX500", name: "Amoxicillin 500 mg" },
  fromBranch: { id: "kandy", name: "Kandy" },
  toBranch: { id: "colombo", name: "Colombo" },
  requester: { id: "u1", fullName: "Shafeek" },
  decider: null,
  transfer: null,
  ...over,
});

describe("Ask another branch (Dec 16, option 4)", () => {
  it("offers only branches with units to sell, most first", () => {
    expect(
      askableBranches([
        { branchId: "a", name: "Galle", available: 0 },
        { branchId: "b", name: "Kandy", available: 40 },
        { branchId: "c", name: "Matara", available: 90 },
      ]).map((branch) => branch.name),
    ).toEqual(["Matara", "Kandy"]);
  });

  it("starts at the reorder gap, capped by what the branch can sell, the web's rule", () => {
    expect(suggestedAskQty(30, 100)).toBe(30);
    expect(suggestedAskQty(30, 12)).toBe(12);
    expect(suggestedAskQty(0, 12)).toBe(1);
  });

  it("wants a whole number within one request's limit", () => {
    expect(askQtyProblem("")).toBe("Enter a whole number of units.");
    expect(askQtyProblem("0")).toBe("Enter a whole number of units.");
    expect(askQtyProblem("20")).toBeNull();
    expect(askQtyProblem("100001")).toBe("That's more than one request can ask for.");
  });

  it("finds an open request for the product, not an answered one", () => {
    expect(openAskFor([request()], "p1")?.id).toBe("r1");
    expect(openAskFor([request({ status: "sent" })], "p1")).toBeNull();
    expect(openAskFor([request()], "p2")).toBeNull();
    expect(openAskFor(undefined, "p1")).toBeNull();
  });

  it("says plainly what was asked and what happens next", () => {
    expect(askedText(request(), "tablet")).toBe(
      "You asked Kandy for 20 tablets on 16 Dec. Waiting for them to send it.",
    );
    expect(askSentText(request())).toBe("Asked Kandy for 20. They'll send it or tell you why not.");
  });

  it("warns gently when asking for more than the branch can sell", () => {
    const kandy = { name: "Kandy", available: 12 };
    expect(askQtyHint(kandy, 10, null)).toBe("Kandy has 12 units to sell.");
    expect(askQtyHint(kandy, 20, null)).toBe("Kandy has 12 to sell, so they may send fewer.");
  });
});
