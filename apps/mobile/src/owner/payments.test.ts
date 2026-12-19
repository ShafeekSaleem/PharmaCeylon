import { creditsLine, invoiceLine, supplierLine, totalsFigures } from "./payments";

const payables = {
  asOf: "2026-12-19T04:30:00Z",
  todayKey: "2026-12-19",
  weekEndKey: "2026-12-25",
  totals: { overdue: 650, dueThisWeek: 500, later: 800, openCredits: 300 },
  suppliers: [],
};

describe("payments presentation", () => {
  it("reads a supplier's money in one line", () => {
    expect(
      supplierLine({ supplierId: "s", name: "Hemas", overdue: 650, dueThisWeek: 300, later: 0, invoices: [] }),
    ).toBe("LKR 650.00 overdue · LKR 300.00 this week");
    expect(
      supplierLine({ supplierId: "s", name: "Hemas", overdue: 0, dueThisWeek: 0, later: 0, invoices: [] }),
    ).toBe("Nothing owed");
  });

  it("says when an invoice is due and how late it is", () => {
    expect(
      invoiceLine({
        id: "1",
        invoiceNumber: "INV-1",
        awaitingInvoice: false,
        branchName: "Kandy",
        dueDate: "2026-12-10",
        balance: 600,
        overdueDays: 9,
      }),
    ).toBe("INV-1 · Kandy · due 10 Dec · 9 days late");
    expect(
      invoiceLine({
        id: "2",
        invoiceNumber: "SINV-2",
        awaitingInvoice: true,
        branchName: null,
        dueDate: "2026-12-21",
        balance: 50,
        overdueDays: 0,
      }),
    ).toBe("Delivery waiting for its invoice · due 21 Dec");
  });

  it("shows the week's end and unused credits", () => {
    expect(totalsFigures(payables)[1]).toEqual({ label: "Due by 25 Dec", value: "LKR 500.00" });
    expect(creditsLine(payables)).toBe("Credits from supplier returns: LKR 300.00 not used yet");
    expect(creditsLine({ ...payables, totals: { ...payables.totals, openCredits: 0 } })).toBeNull();
  });
});
