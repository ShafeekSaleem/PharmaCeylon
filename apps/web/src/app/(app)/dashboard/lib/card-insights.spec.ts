import {
  branchRevenueInsights,
  businessOverviewInsights,
  compareBranchesInsights,
  customerBreakdownInsights,
  topSuppliersInsights,
  cashierInsights,
  counterWaitingInsights,
  footfallInsights,
  loyaltyInsights,
  counterSetupInsights,
  paymentMixInsights,
  receivingInsights,
  salesTargetInsights,
  supplierPaymentInsights,
  topProductsInsights,
  branchStockInsights,
  branchVisitsInsights,
  branchWorkInsights,
} from "./card-insights";

const ids = (list: { id: string }[]) => list.map((item) => item.id);

describe("gallery card insights", () => {
  it("payment mix: notes credit sales and a cash-heavy day", () => {
    expect(
      ids(
        paymentMixInsights(
          [
            { label: "Cash", value: 70_000, pct: 72 },
            { label: "Credit", value: 27_000, pct: 28 },
          ],
          "Today",
        ),
      ),
    ).toEqual(["payment-mix.credit", "payment-mix.cash"]);
    expect(paymentMixInsights([{ label: "Card", value: 10, pct: 100 }], "Today")[0].headline).toBe(
      "Card leads with 100% of today's payments.",
    );
  });

  it("cashiers: one person carrying the counter, and a much smaller average sale", () => {
    const notes = cashierInsights([
      { name: "Nimal", sales: 90_000, transactions: 30 },
      { name: "Kasun", sales: 5_000, transactions: 10 },
    ]);
    expect(ids(notes)).toEqual(["cashiers.one-carries", "cashiers.small-sales"]);
    expect(notes[0].headline).toBe("Nimal took 95% of today's sales.");
    expect(cashierInsights([{ name: "Solo", sales: 10, transactions: 1 }])[0].id).toBe("cashiers.top");
    expect(ids(cashierInsights([]))).toEqual(["cashiers.none"]);
  });

  it("top products: only a clear leader", () => {
    expect(
      topProductsInsights([
        { id: "p1", name: "Panadol", qty: 20 },
        { id: "p2", name: "Siddhalepa", qty: 8 },
      ])[0].action.href,
    ).toBe("/products/p1");
    expect(
      topProductsInsights([
        { id: "p1", name: "Panadol", qty: 10 },
        { id: "p2", name: "Siddhalepa", qty: 8 },
      ])[0].headline,
    ).toBe("Panadol leads today with 10 sold.");
  });

  it("receiving: overdue first, and nothing about orders without purchasing access", () => {
    expect(ids(receivingInsights({ overdue: 2, dueToday: 1, transfersOnTheWay: 1, canViewPurchasing: true }))).toEqual([
      "receiving.overdue",
      "receiving.today",
      "receiving.transfers",
    ]);
    expect(ids(receivingInsights({ overdue: 2, dueToday: 1, transfersOnTheWay: 0, canViewPurchasing: false }))).toEqual([]);
    expect(
      ids(receivingInsights({ overdue: 0, dueToday: 0, awaiting: 3, transfersOnTheWay: 0, canViewPurchasing: true })),
    ).toEqual(["receiving.awaiting"]);
  });

  it("loyalty: expiring points, quiet members and new joiners", () => {
    const notes = loyaltyInsights({
      members: { active: 120, joined: 6 },
      lapsing: { total: 14, days: 60 },
      expiringSoon: { points: 3_200, members: 9, days: 30 },
    });
    expect(ids(notes)).toEqual(["loyalty.expiring", "loyalty.lapsing", "loyalty.joined"]);
    expect(notes[0].headline).toBe("9 members' points expire in 30 days.");
  });

  it("loyalty and counters: an empty card still gets a note (Dec 21)", () => {
    expect(
      ids(
        loyaltyInsights({
          members: { active: 0, joined: 0 },
          lapsing: { total: 0, days: 60 },
          expiringSoon: { points: 0, members: 0, days: 30 },
        }),
      ),
    ).toEqual(["loyalty.empty"]);
    expect(ids(counterSetupInsights(0))).toEqual(["counters.none"]);
    expect(counterSetupInsights(2)).toEqual([]);
  });

  it("branch revenue: a branch with no sales comes before a leader", () => {
    expect(
      ids(branchRevenueInsights([
        { name: "Colombo", monthSales: 500_000 },
        { name: "Kandy", monthSales: 0 },
      ])),
    ).toEqual(["branch-revenue.silent", "branch-revenue.leader"]);
    expect(
      branchRevenueInsights([
        { name: "Colombo", monthSales: 700_000 },
        { name: "Kandy", monthSales: 300_000 },
      ])[0].headline,
    ).toBe("Colombo brings in 70% of this month's sales.");
  });

  it("supplier payments: overdue is a risk, and the link follows access", () => {
    const notes = supplierPaymentInsights({ overdue: 12_000, nextSevenDays: 4_000, canViewInvoices: false });
    expect(ids(notes)).toEqual(["supplier-payments.overdue", "supplier-payments.week"]);
    expect(notes[0].tone).toBe("risk");
    expect(notes[0].action.href).toBe("/reports?category=purchasing&report=supplier-spend");
    // Dec 21: with invoices open to them, the link opens on the overdue invoices alone.
    expect(
      supplierPaymentInsights({ overdue: 12_000, nextSevenDays: 0, canViewInvoices: true })[0].action.href,
    ).toBe("/purchasing/invoices?status=overdue");
    expect(
      supplierPaymentInsights({ overdue: 0, nextSevenDays: 4_000, canViewInvoices: true })[0].action.href,
    ).toBe("/purchasing/invoices?status=outstanding");
  });

  it("sales vs target: names the branch furthest behind, or says all are on pace", () => {
    const behind = salesTargetInsights(
      [
        { name: "Colombo", achievementPct: 60, targetAmount: 1_000_000 },
        { name: "Kandy", achievementPct: 30, targetAmount: 500_000 },
      ],
      65,
    );
    expect(behind[0].headline).toBe("Kandy is at 30% of its target, with 65% of the month gone.");
    expect(behind[0].tone).toBe("risk");
    expect(salesTargetInsights([{ name: "Colombo", achievementPct: 70, targetAmount: 1 }], 65)[0].id).toBe(
      "sales-target.on-pace",
    );
    expect(salesTargetInsights([{ name: "Colombo", achievementPct: 1, targetAmount: 1 }], 10)[0].id).toBe(
      "sales-target.early",
    );
  });

  it("counter waiting: only jobs a day old or more", () => {
    const now = new Date("2026-12-20T10:00:00Z");
    expect(counterWaitingInsights([{ createdAt: "2026-12-20T08:00:00Z" }], now)[0].headline).toBe(
      "1 job waits for someone at the counter.",
    );
    expect(counterWaitingInsights([], now)).toEqual([]);
    expect(counterWaitingInsights([{ createdAt: "2026-12-16T08:00:00Z" }], now)[0]).toMatchObject({
      tone: "risk",
      headline: "The oldest counter job has waited 4 days.",
    });
  });

  it("footfall: compares only the hours that have passed", () => {
    const notes = footfallInsights({
      values: [10, 5, null],
      reference: [20, 20, 30],
      referenceLabel: "8-week avg for this weekday",
      unit: "visits",
    });
    expect(notes[0].headline).toBe("62% fewer visits than usual for these hours.");
    expect(footfallInsights({ values: [3], reference: [4], referenceLabel: "x", unit: "visits" })).toEqual([]);
    expect(
      footfallInsights({ values: [3], reference: [4], referenceLabel: "x", unit: "visits", totalSoFar: 3, peakLabel: "10 AM" })[0]
        .headline,
    ).toBe("3 visits so far, busiest at 10 AM.");
  });

  it("business overview: purchases ahead of sales", () => {
    expect(businessOverviewInsights({ revenue: 100, purchases: 150, periodLabel: "This month" })[0].headline).toBe(
      "Purchases are ahead of sales this month.",
    );
    expect(businessOverviewInsights({ revenue: 200, purchases: 150, periodLabel: "This month" })[0].id).toBe(
      "business-overview.gap",
    );
    expect(businessOverviewInsights({ revenue: 0, purchases: 150, periodLabel: "This month" })).toEqual([]);
  });

  it("compare branches: a branch well down comes before one well up", () => {
    const branches = [
      { name: "Colombo", total: 130, previousTotal: 100 },
      { name: "Kandy", total: 60, previousTotal: 100 },
    ];
    expect(compareBranchesInsights(branches, 7)[0].headline).toBe("Kandy sold 40% less than the 7 days before.");
    expect(compareBranchesInsights([branches[0]], 7)[0].id).toBe("compare-branches.up");
    expect(compareBranchesInsights([{ name: "New", total: 50, previousTotal: 0 }], 7)[0].id).toBe(
      "compare-branches.leader",
    );
  });

  it("top suppliers: overdue orders and one supplier owed most", () => {
    const notes = topSuppliersInsights({
      suppliers: [
        { name: "Hemas", outstanding: 600 },
        { name: "Cargills", outstanding: 200 },
      ],
      totalOutstanding: 1_000,
      totalOverduePos: 2,
    });
    expect(ids(notes)).toEqual(["top-suppliers.overdue-orders", "top-suppliers.one-owed"]);
    expect(notes[1].headline).toBe("Hemas is owed 60% of what you owe suppliers.");
  });

  it("customer breakdown: mostly walk-ins, and a good day for new customers", () => {
    expect(ids(customerBreakdownInsights({ total: 20, newCustomers: 6, walkIn: 18 }))).toEqual([
      "customers.walk-ins",
      "customers.new",
    ]);
    expect(customerBreakdownInsights({ total: 5, newCustomers: 1, walkIn: 3 })[0].headline).toBe(
      "40% of today's 5 visits were from registered customers.",
    );
  });
});

describe("All branches cards (Dec 21)", () => {
  it("names the branch most out of stock", () => {
    const [first] = branchStockInsights([
      { name: "Kandy", out: 12, low: 3 },
      { name: "Colombo", out: 2, low: 9 },
    ]);
    expect(first!.headline).toBe("Kandy has 12 items out of stock.");
    expect(first!.tone).toBe("risk");
    expect(branchStockInsights([{ name: "Kandy", out: 0, low: 0 }])[0]!.tone).toBe("good");
  });

  it("names the branch furthest behind on its work", () => {
    const [first] = branchWorkInsights([
      { name: "Kandy", overdue: 2 },
      { name: "Galle", overdue: 0 },
    ]);
    expect(first!.headline).toBe("Kandy has 2 overdue tasks.");
    expect(first!.action.href).toBe("/dashboard?work=branches&filter=overdue");
  });

  it("points out a branch where most visits are walk-ins, otherwise the busiest", () => {
    expect(
      branchVisitsInsights([{ name: "Kandy", total: 20, walkIn: 18 }])[0]!.id,
    ).toBe("branches-visits.walk-ins");
    expect(
      branchVisitsInsights([
        { name: "Kandy", total: 30, walkIn: 5 },
        { name: "Galle", total: 10, walkIn: 2 },
      ])[0]!.headline,
    ).toBe("Kandy is busiest today with 75% of visits.");
  });
});
