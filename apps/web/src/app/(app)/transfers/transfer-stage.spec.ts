import type { TransferListItem } from "./types";
import {
  matchesTransferFilter,
  routeLine,
  shortBranchName,
  transferDirection,
  transferLateLine,
  transferNextStep,
  transferPeriodTotals,
  transferReceivedLine,
  transferStage,
  transferStageCounts,
  transferStageForFilter,
} from "./transfer-stage";

const TODAY = new Date(2026, 11, 7, 10, 0, 0);
const HERE = "kandy";

function transfer(overrides: Partial<TransferListItem> = {}): TransferListItem {
  return {
    id: "t1",
    transferNumber: "TR-1",
    status: "in_transit",
    fromBranchId: HERE,
    toBranchId: "negombo",
    notes: null,
    expectedOn: "2026-12-10",
    requestedBy: "u1",
    approvedBy: null,
    receivedBy: null,
    createdAt: new Date(2026, 11, 1).toISOString(),
    updatedAt: new Date(2026, 11, 6).toISOString(),
    fromBranch: { id: HERE, code: "K", name: "Kandy — Branch 2" },
    toBranch: { id: "negombo", code: "N", name: "Negombo — Beach Road" },
    requester: { id: "u1", fullName: "Nimal P." },
    approver: null,
    receiver: null,
    items: [
      { id: "i1", productId: "p1", batchId: "b1", qty: 6, receivedQty: 0, product: { id: "p1", sku: "P1", name: "Para" } },
    ],
    ...overrides,
  };
}

const always = () => true;
const perms = { branchId: HERE, canApprove: true, canWrite: true, physicalOnWeb: false };

describe("stages", () => {
  it("folds rejected into cancelled and keeps old status links", () => {
    expect(transferStage("rejected")).toBe("cancelled");
    expect(transferStageForFilter("rejected")).toBe("cancelled");
    expect(transferStageForFilter("in_transit")).toBe("on_the_way");
    expect(transferStageForFilter("overdue")).toBeNull();
  });

  it("keeps open transfers from any date, finished ones from the period", () => {
    const never = () => false;
    expect(matchesTransferFilter(transfer(), "all", never)).toBe(true);
    expect(matchesTransferFilter(transfer({ status: "received" }), "all", never)).toBe(false);
    expect(matchesTransferFilter(transfer({ status: "rejected" }), "cancelled", always)).toBe(true);
  });
});

describe("direction and route", () => {
  it("reads the transfer from the selected branch", () => {
    expect(transferDirection(transfer(), HERE)).toBe("out");
    expect(transferDirection(transfer({ fromBranchId: "negombo", toBranchId: HERE }), HERE)).toBe("in");
    expect(transferDirection(transfer({ fromBranchId: "a", toBranchId: "b" }), HERE)).toBe("other");
  });

  it("says who asked, when it was approved or when it left", () => {
    expect(routeLine(transfer({ status: "requested" }), "out")).toBe("Going out · asked by Nimal P.");
    // Sent on another branch's request: the person at that branch who asked is named.
    expect(
      routeLine(
        transfer({
          status: "requested",
          stockRequest: { id: "r1", requestedAt: "2026-12-07T04:00:00.000Z", requester: { id: "u9", fullName: "Kamala S." } },
        }),
        "out",
      ),
    ).toBe("Going out · asked by Kamala S.");
    expect(routeLine(transfer({ dispatchedAt: new Date(2026, 10, 18).toISOString() }), "in")).toBe(
      "Coming in · dispatched 18 Nov",
    );
    expect(routeLine(transfer({ status: "received" }), "in")).toBe("Coming in");
  });

  it("shortens a branch name to the town", () => {
    expect(shortBranchName("Negombo — Beach Road")).toBe("Negombo");
    expect(shortBranchName("Galle")).toBe("Galle");
  });
});

describe("transferLateLine", () => {
  it("counts days late while out, and days to go before", () => {
    expect(transferLateLine(transfer({ expectedOn: "2026-11-19" }), TODAY)).toEqual({ text: "18 days late", late: true });
    expect(transferLateLine(transfer({ expectedOn: "2026-12-09" }), TODAY)?.text).toBe("In 2 days");
    expect(transferLateLine(transfer({ expectedOn: "2026-12-07" }), TODAY)?.text).toBe("Due today");
  });

  it("says on time or arrived late once received, nothing when cancelled", () => {
    const received = { status: "received" as const, expectedOn: "2026-11-28" };
    expect(transferLateLine(transfer({ ...received, receivedAt: "2026-11-27T10:00:00Z" }), TODAY)?.text).toBe("On time");
    expect(transferLateLine(transfer({ ...received, receivedAt: "2026-12-01T10:00:00Z" }), TODAY)?.text).toBe(
      "Arrived 3 days late",
    );
    expect(transferLateLine(transfer({ status: "cancelled" }), TODAY)).toBeNull();
  });
});

describe("counts and totals", () => {
  it("notes approvals waiting on the viewer and late transfers", () => {
    const rows = [
      transfer({ id: "a", status: "requested" }),
      transfer({ id: "b", expectedOn: "2026-11-30" }),
      transfer({ id: "c" }),
      transfer({ id: "d", status: "approved" }),
    ];
    const counts = transferStageCounts(rows, { canApproveHere: () => true, periodLabel: "This month", inPeriod: always });
    const by = Object.fromEntries(counts.map((c) => [c.stage, c]));
    expect(by.awaiting_approval).toMatchObject({ count: 1, note: "Needs you", tone: "late" });
    expect(by.ready_to_send).toMatchObject({ count: 1, note: "Approved, not dispatched" });
    expect(by.on_the_way.count).toBe(2);
    expect(by.received.note).toBe("This month");
  });

  it("adds units sent from and received at the branch", () => {
    const rows = [
      transfer({ items: [{ id: "i", productId: "p", batchId: null, qty: 10, receivedQty: 0, product: { id: "p", sku: "", name: "" } }] }),
      transfer({
        status: "received",
        fromBranchId: "negombo",
        toBranchId: HERE,
        items: [{ id: "i", productId: "p", batchId: null, qty: 4, receivedQty: 4, product: { id: "p", sku: "", name: "" } }],
      }),
      transfer({ status: "requested" }),
    ];
    expect(transferPeriodTotals(rows, HERE, always)).toEqual({ sent: 10, received: 4, onTheWay: 1 });
  });

  it("reads received units against the transfer", () => {
    expect(transferReceivedLine(transfer())).toEqual({ received: 0, total: 6, percent: 0 });
  });
});

describe("transferNextStep", () => {
  it("approves at the sending branch, hands physical work to the counter", () => {
    expect(transferNextStep(transfer({ status: "requested" }), perms).label).toBe("Approve");
    expect(transferNextStep(transfer({ status: "approved" }), perms)).toEqual({
      kind: "counter",
      label: "Dispatch at the counter",
    });
    const incoming = transfer({ fromBranchId: "negombo", toBranchId: HERE });
    expect(transferNextStep(incoming, perms).label).toBe("Receive at the counter");
    expect(transferNextStep(incoming, { ...perms, physicalOnWeb: true })).toEqual({ kind: "open", label: "Receive" });
  });

  it("chases the receiving branch when an outgoing transfer is late", () => {
    const late = transfer({ expectedOn: "2020-01-01" });
    expect(transferNextStep(late, perms).label).toBe("Chase Negombo");
    expect(transferNextStep(transfer({ status: "received" }), perms).label).toBe("View");
  });
});
