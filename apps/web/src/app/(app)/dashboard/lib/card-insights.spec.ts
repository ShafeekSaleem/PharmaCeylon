import {
  branchRevenueInsights,
  cashierInsights,
  counterWaitingInsights,
  footfallInsights,
  loyaltyInsights,
  paymentMixInsights,
  receivingInsights,
  salesTargetInsights,
  supplierPaymentInsights,
  topProductsInsights,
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
    expect(paymentMixInsights([{ label: "Card", value: 10, pct: 100 }], "Today")).toEqual([]);
  });

  it("cashiers: one person carrying the counter, and a much smaller average sale", () => {
    const notes = cashierInsights([
      { name: "Nimal", sales: 90_000, transactions: 30 },
      { name: "Kasun", sales: 5_000, transactions: 10 },
    ]);
    expect(ids(notes)).toEqual(["cashiers.one-carries", "cashiers.small-sales"]);
    expect(notes[0].headline).toBe("Nimal took 95% of today's sales.");
    expect(cashierInsights([{ name: "Solo", sales: 10, transactions: 1 }])).toEqual([]);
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
      ]),
    ).toEqual([]);
  });

  it("receiving: overdue first, and nothing about orders without purchasing access", () => {
    expect(ids(receivingInsights({ overdue: 2, dueToday: 1, transfersOnTheWay: 1, canViewPurchasing: true }))).toEqual([
      "receiving.overdue",
      "receiving.today",
      "receiving.transfers",
    ]);
    expect(ids(receivingInsights({ overdue: 2, dueToday: 1, transfersOnTheWay: 0, canViewPurchasing: false }))).toEqual([]);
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

  it("branch revenue: a branch with no sales comes before a leader", () => {
    expect(
      ids(branchRevenueInsights([
        { name: "Colombo", monthSales: 500_000 },
        { name: "Kandy", monthSales: 0 },
      ])),
    ).toEqual(["branch-revenue.silent"]);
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
    expect(salesTargetInsights([{ name: "Colombo", achievementPct: 1, targetAmount: 1 }], 10)).toEqual([]);
  });

  it("counter waiting: only jobs a day old or more", () => {
    const now = new Date("2026-12-20T10:00:00Z");
    expect(counterWaitingInsights([{ createdAt: "2026-12-20T08:00:00Z" }], now)).toEqual([]);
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
  });
});
