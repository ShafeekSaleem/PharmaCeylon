import type { StockListRow } from "../api/stock";
import {
  addLines,
  askCandidates,
  askResultText,
  expiringLine,
  isNewKind,
  lineFromSearch,
  managesBranch,
  MONTH_DAY_OPTIONS,
  newMenuFor,
  poCandidates,
  poCreatedText,
  removeLine,
  removedText,
  requestLine,
  restoreLine,
  sendCandidates,
  setLineQty,
  shortBatchText,
  todoAddedText,
  todoProblem,
} from "./new-work";

const row = (
  id: string,
  available: number,
  reorderLevel: number,
  others: { branchId: string; name: string; available: number }[],
): StockListRow => ({
  productId: id,
  qtyOnHand: available,
  availableQty: available,
  quarantinedQty: 0,
  reservedQty: 0,
  expiredQty: 0,
  stockStatus: available <= 0 ? "out" : "low",
  reorderGap: Math.max(0, reorderLevel - available),
  batchCount: 1,
  nearExpiryBatchCount: 0,
  nextExpiry: null,
  lastSoldAt: null,
  otherBranches: others,
  product: {
    id,
    sku: id,
    name: `Product ${id}`,
    genericName: null,
    brandName: null,
    strength: null,
    dosageForm: null,
    unit: null,
    reorderLevel,
    isControlled: false,
    requiresPrescription: false,
  },
});

describe("+ New on Work (phase 3)", () => {
  it("shows only what the person may start at the branch", () => {
    expect(newMenuFor([]).map((e) => e.kind)).toEqual([]);
    expect(newMenuFor(["purchasing.manage"]).map((e) => e.kind)).toEqual([]);
    expect(
      newMenuFor(["purchasing.manage", "costs.view", "transfers.manage", "stocktakes.use"]).map(
        (e) => e.kind,
      ),
    ).toEqual(["po", "send", "ask", "stocktake"]);
    expect(newMenuFor(["transfers.manage"]).map((e) => e.kind)).toEqual(["send", "ask"]);
    expect(newMenuFor(["products.view"]).map((e) => e.kind)).toEqual(["todo"]);
    expect(isNewKind("po")).toBe(true);
    expect(isNewKind("todo")).toBe(true);
    expect(isNewKind("routine")).toBe(false);
  });

  it("fills a purchase order line with the suggested amount and the stock line", () => {
    const [line] = poCandidates([
      {
        productId: "p1",
        sku: "P1",
        name: "Panadol",
        available: 3,
        reorderLevel: 20,
        suggestedQty: 40,
        suggestedPacks: null,
        unitsPerPack: 1,
        packLabel: null,
        unitCost: "10.00",
        reason: "at_or_below_reorder_level",
      },
    ]);
    expect(line).toMatchObject({ productId: "p1", qty: 40, hint: "3 left · reorder at 20" });
  });

  it("asks a branch only for what it has, up to the gap here", () => {
    const lines = askCandidates(
      [
        row("a", 2, 20, [{ branchId: "kandy", name: "Kandy", available: 40 }]),
        row("b", 0, 10, [{ branchId: "kandy", name: "Kandy", available: 4 }]),
        row("c", 1, 10, [{ branchId: "galle", name: "Galle", available: 9 }]),
      ],
      "kandy",
    );
    expect(lines.map((l) => [l.productId, l.qty])).toEqual([
      ["a", 18],
      ["b", 4],
    ]);
    expect(lines[0]!.hint).toBe("2 left · reorder at 20 · they have 40");
  });

  it("sends what the other branch is short of and this branch can spare", () => {
    const lines = sendCandidates(
      [
        row("a", 0, 10, [{ branchId: "matale", name: "Matale", available: 24 }]),
        row("b", 2, 10, [{ branchId: "matale", name: "Matale", available: 8 }]),
        row("c", 1, 10, []),
      ],
      "matale",
      "Matale",
      "Kandy",
    );
    expect(lines.map((l) => [l.productId, l.qty])).toEqual([["a", 10]]);
    expect(lines[0]!.hint).toBe("Kandy: none left · Matale has 24");
  });

  it("changes, removes, puts back and adds lines", () => {
    const a = lineFromSearch(row("a", 5, 10, []), 3);
    const b = lineFromSearch(row("b", 0, 10, []));
    let lines = addLines([], [a, b]);
    lines = setLineQty(lines, "a", 0);
    expect(lines[0]!.qty).toBe(1);
    lines = setLineQty(lines, "a", 12);
    expect(lines[0]!.qty).toBe(12);
    const { lines: fewer, removed } = removeLine(lines, "a");
    expect(fewer.map((l) => l.productId)).toEqual(["b"]);
    expect(removedText(removed!)).toBe("Removed Product a");
    expect(restoreLine(fewer, removed!).map((l) => l.productId)).toEqual(["a", "b"]);
    expect(addLines(lines, [a]).length).toBe(2);
    expect(removeLine(lines, "zz").removed).toBeNull();
  });

  it("says what happened in plain words", () => {
    expect(poCreatedText("PO-0042", "pending_approval")).toBe("PO-0042 is waiting for approval.");
    expect(poCreatedText("PO-0043", "draft")).toBe("PO-0043 is saved as a draft.");
    expect(askResultText("Kandy", 2, [])).toBe("Asked Kandy for 2 products.");
    expect(
      askResultText("Kandy", 1, [
        { name: "Ventolin", message: "Already asked." },
        { name: "Amoxil", message: "x" },
      ]),
    ).toBe("Asked Kandy for 1 product. Ventolin and 1 more didn't go: Already asked.");
    expect(shortBatchText("Panadol", 4)).toBe("Panadol: only 4 to send here.");
    expect(shortBatchText("Panadol", 0)).toBe("Panadol: none to send here.");
  });
});

describe("Filled in from a suggestion (phase 3b)", () => {
  it("answers a stock request with the product and amount asked", () => {
    const line = requestLine({
      id: "r1",
      status: "open",
      qty: 20,
      neededBy: "2026-12-19",
      note: null,
      requestedAt: "2026-12-17T03:00:00.000Z",
      decidedAt: null,
      declineReason: null,
      product: { id: "p1", sku: "PAN-500", name: "Panadol 500mg" },
      fromBranch: { id: "b1", name: "Matale" },
      toBranch: { id: "b2", name: "Kandy" },
      requester: { id: "u1", fullName: "Nimal Perera" },
      decider: null,
      transfer: null,
    });
    expect(line).toMatchObject({ productId: "p1", name: "Panadol 500mg", qty: 20 });
    expect(line.hint).toBe("Kandy asked for 20 · needed by 19 Dec");
  });

  it("sends the units of an expiring product that may not sell here", () => {
    expect(expiringLine("p1", "Panadol 500mg", 30)).toMatchObject({ productId: "p1", qty: 30 });
    expect(expiringLine("p1", "Panadol 500mg", Number.NaN).qty).toBe(1);
  });
});

describe("New to-do (phase 4)", () => {
  it("lets only an owner or manager there with management give to-dos and set routines", () => {
    const roles = [
      { branchId: "b1", role: "manager" },
      { branchId: "b2", role: "pharmacist" },
    ];
    expect(managesBranch(["tenant.management"], roles, "b1")).toBe(true);
    expect(managesBranch(["tenant.management"], roles, "b2")).toBe(false);
    expect(managesBranch([], roles, "b1")).toBe(false);
    expect(managesBranch(["tenant.management"], undefined, "b1")).toBe(false);
  });

  it("says what the form is missing", () => {
    expect(todoProblem("  ", "once", [], "")).toBe("Say what needs doing.");
    expect(todoProblem("Check fridge log", "weekly", [], "")).toBe("Pick the days it repeats on.");
    expect(todoProblem("Pay rent", "monthly", [], "")).toBe("Pick the day of the month.");
    expect(todoProblem("Check fridge log", "weekly", [1], "")).toBeNull();
    expect(todoProblem("Call Hemas", "once", [], "")).toBeNull();
  });

  it("says when a routine's first one shows", () => {
    expect(todoAddedText(null, "2026-12-17")).toBe("Added to Work.");
    expect(todoAddedText("2026-12-17", "2026-12-17")).toBe(
      "Added to Work. The first one is today.",
    );
    expect(todoAddedText("2026-12-21", "2026-12-17")).toBe("Added. The first one shows on 21 Dec.");
    expect(MONTH_DAY_OPTIONS).toHaveLength(28);
  });
});
