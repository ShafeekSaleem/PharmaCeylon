import type { PoStatus, PurchaseOrderListItem } from "./types";
import {
  daysLate,
  lateLine,
  madeLine,
  matchesStageFilter,
  periodTotals,
  poNextStep,
  poStage,
  receivedLine,
  rowStageLabel,
  stageCounts,
  stageForFilter,
  worstLateSupplier,
} from "./po-stage";

const TODAY = new Date(2026, 11, 7, 10, 0, 0);

function order(overrides: Partial<PurchaseOrderListItem> & { received?: number } = {}): PurchaseOrderListItem {
  const { received, ...rest } = overrides;
  return {
    id: "po1",
    poNumber: "PO-1",
    status: "issued",
    expectedOn: "2026-12-10",
    notes: null,
    createdAt: new Date(2026, 11, 1).toISOString(),
    supplier: { id: "s1", code: "S1", name: "Sunshine" },
    items: [
      {
        id: "i1",
        productId: "p1",
        orderedQty: 100,
        unitCost: "10",
        discountPercent: "0",
        taxPercent: "0",
        product: { id: "p1", name: "Paracetamol", sku: "PARA" } as PurchaseOrderListItem["items"][number]["product"],
      },
    ],
    goodsReceipts: received ? [{ items: [{ productId: "p1", receivedQty: received }] }] : [],
    ...rest,
  };
}

const always = () => true;

describe("poStage", () => {
  it("folds cancelled and short-closed into one closed stage", () => {
    const stages = (["cancelled", "short_closed"] as PoStatus[]).map(poStage);
    expect(stages).toEqual(["closed", "closed"]);
  });

  it("maps old status links onto a stage", () => {
    expect(stageForFilter("issued")).toBe("with_supplier");
    expect(stageForFilter("cancelled")).toBe("closed");
    expect(stageForFilter("overdue")).toBeNull();
  });
});

describe("lateness", () => {
  it("counts whole days past the expected date for an order still with the supplier", () => {
    expect(daysLate(order({ expectedOn: "2026-12-02" }), TODAY)).toBe(5);
    expect(lateLine(order({ expectedOn: "2026-12-06" }), TODAY)).toEqual({ text: "1 day late", late: true });
  });

  it("says due today, due in N days, or that no date was agreed", () => {
    expect(lateLine(order({ expectedOn: "2026-12-07" }), TODAY)?.text).toBe("Due today");
    expect(lateLine(order({ expectedOn: "2026-12-10" }), TODAY)?.text).toBe("Due in 3 days");
    expect(lateLine(order({ expectedOn: null }), TODAY)?.text).toBe("No date agreed");
  });

  it("never calls a draft or a received order late", () => {
    expect(daysLate(order({ status: "draft", expectedOn: "2026-11-01" }), TODAY)).toBe(0);
    expect(lateLine(order({ status: "received", expectedOn: "2026-11-01" }), TODAY)).toBeNull();
  });
});

describe("receivedLine", () => {
  it("reads good units booked in against units ordered", () => {
    expect(receivedLine(order({ status: "partially_received", received: 40 }))).toEqual({
      received: 40,
      ordered: 100,
      percent: 40,
    });
  });
});

describe("stageCounts", () => {
  const rows = [
    order({ id: "d1", status: "draft", createdAt: new Date(2026, 10, 20).toISOString() }),
    order({ id: "d2", status: "draft" }),
    order({ id: "a1", status: "pending_approval" }),
    order({ id: "w1", expectedOn: "2026-12-01" }),
    order({ id: "w2" }),
    order({ id: "r1", status: "received", createdAt: new Date(2026, 8, 1).toISOString() }),
    order({ id: "r2", status: "received" }),
  ];
  const recent = (r: PurchaseOrderListItem) => new Date(r.createdAt) >= new Date(2026, 10, 7);

  it("notes old drafts, approvals waiting on the viewer and late orders", () => {
    const counts = stageCounts(rows, { canApprove: true, receivedLabel: "Last 30 days", inPeriod: recent }, TODAY);
    const by = Object.fromEntries(counts.map((c) => [c.stage, c]));
    expect(by.draft).toMatchObject({ count: 2, note: "1 older than a week", tone: "warn" });
    expect(by.awaiting_approval).toMatchObject({ count: 1, note: "Needs you", tone: "late" });
    expect(by.with_supplier).toMatchObject({ count: 2, note: "1 late", tone: "late" });
  });

  it("counts finished orders in the period only", () => {
    const counts = stageCounts(rows, { canApprove: false, receivedLabel: "Last 30 days", inPeriod: recent }, TODAY);
    const received = counts.find((c) => c.stage === "received")!;
    expect(received).toMatchObject({ count: 1, note: "Last 30 days" });
    expect(counts.find((c) => c.stage === "awaiting_approval")!.note).toBe("");
  });
});

describe("matchesStageFilter", () => {
  const old = order({ status: "received", createdAt: new Date(2026, 5, 1).toISOString() });
  const oldOpen = order({ status: "issued", createdAt: new Date(2026, 5, 1).toISOString(), expectedOn: "2026-07-01" });
  const recent = (r: PurchaseOrderListItem) => new Date(r.createdAt) >= new Date(2026, 10, 7);

  it("keeps open orders from any date but finished ones from the period", () => {
    expect(matchesStageFilter(oldOpen, "all", recent, TODAY)).toBe(true);
    expect(matchesStageFilter(old, "all", recent, TODAY)).toBe(false);
    expect(matchesStageFilter(old, "received", recent, TODAY)).toBe(false);
    expect(matchesStageFilter(old, "received", always, TODAY)).toBe(true);
  });

  it("keeps the old overdue and receivable links working", () => {
    expect(matchesStageFilter(oldOpen, "overdue", recent, TODAY)).toBe(true);
    expect(matchesStageFilter(order({ status: "partially_received" }), "receivable", recent, TODAY)).toBe(true);
    expect(matchesStageFilter(order({ status: "draft" }), "receivable", recent, TODAY)).toBe(false);
  });

  it("puts cancelled and short-closed orders under closed", () => {
    expect(matchesStageFilter(order({ status: "short_closed" }), "closed", always, TODAY)).toBe(true);
    expect(matchesStageFilter(order({ status: "cancelled" }), "closed", always, TODAY)).toBe(true);
  });
});

describe("periodTotals", () => {
  it("counts only orders sent to a supplier, split into received and still on order", () => {
    const totals = periodTotals(
      [
        order({ status: "partially_received", received: 25 }),
        order({ status: "received", received: 100 }),
        order({ status: "draft" }),
        order({ status: "pending_approval" }),
        order({ status: "cancelled" }),
      ],
      always,
    );
    expect(totals).toEqual({ ordered: 2000, received: 1250, onOrder: 750, count: 5 });
  });
});

describe("poNextStep and worstLateSupplier", () => {
  it("offers issue, approve, chase or view", () => {
    const perms = { canWrite: true, canApprove: true };
    expect(poNextStep(order({ status: "draft" }), perms, TODAY).label).toBe("Issue");
    expect(poNextStep(order({ status: "pending_approval" }), perms, TODAY).label).toBe("Approve");
    expect(poNextStep(order({ expectedOn: "2026-12-01" }), perms, TODAY)).toEqual({
      kind: "supplier",
      label: "Chase supplier",
      supplierId: "s1",
    });
    expect(poNextStep(order(), perms, TODAY).label).toBe("View order");
    expect(poNextStep(order({ status: "pending_approval" }), { canWrite: true, canApprove: false }, TODAY).label).toBe(
      "View order",
    );
  });

  it("names the supplier with the most late orders", () => {
    const rows = [
      order({ id: "1", expectedOn: "2026-12-01" }),
      order({ id: "2", expectedOn: "2026-12-02" }),
      order({ id: "3", expectedOn: "2026-12-01", supplier: { id: "s2", code: "S2", name: "Hemas" } }),
      order({ id: "4", expectedOn: "2026-12-20", supplier: { id: "s2", code: "S2", name: "Hemas" } }),
    ];
    expect(worstLateSupplier(rows, TODAY)).toEqual({ id: "s1", name: "Sunshine", late: 2 });
    expect(worstLateSupplier([order()], TODAY)).toBeNull();
  });
});

describe("a delivery waiting to be booked in (#205 Phase 4)", () => {
  const perms = { canWrite: true, canApprove: true };
  const atCounter = {
    source: "prepared_receipt" as const,
    id: "pr1",
    state: "at_counter" as const,
    since: "2026-12-05T04:00:00.000Z",
  };
  const needsApproval = {
    source: "held_delivery" as const,
    id: "hd1",
    state: "needs_approval" as const,
    since: "2026-12-05T04:00:00.000Z",
  };

  it("shows the row as delivered, not booked in", () => {
    expect(rowStageLabel(order({ waitingDelivery: atCounter }))).toBe("Delivered, not booked in");
    expect(rowStageLabel(order())).toBe("With supplier");
  });

  it("says At the counter instead of chasing a supplier who has delivered", () => {
    const late = order({ expectedOn: "2026-12-01", waitingDelivery: atCounter });
    expect(poNextStep(late, perms, TODAY)).toEqual({ kind: "note", label: "At the counter" });
  });

  it("lets an approver review a delivery that waits for approval, and tells others it waits", () => {
    expect(poNextStep(order({ waitingDelivery: needsApproval }), perms, TODAY)).toEqual({
      kind: "delivery",
      label: "Review delivery",
      heldDeliveryId: "hd1",
    });
    expect(
      poNextStep(order({ waitingDelivery: { ...needsApproval, source: "prepared_receipt" } }), perms, TODAY),
    ).toEqual({ kind: "delivery", label: "Review delivery", heldDeliveryId: null });
    expect(poNextStep(order({ waitingDelivery: needsApproval }), { canWrite: true, canApprove: false }, TODAY)).toEqual({
      kind: "note",
      label: "Delivery awaiting approval",
    });
  });

  it("dates the order by when it was issued, falling back to when it was made", () => {
    expect(madeLine(order({ issuedAt: new Date(2026, 10, 6, 9).toISOString() }))).toBe("Issued 6 Nov");
    expect(madeLine(order({ issuedAt: null }))).toBe("Created 1 Dec");
  });
});
