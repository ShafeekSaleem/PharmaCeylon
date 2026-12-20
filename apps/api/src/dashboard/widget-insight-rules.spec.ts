import {
  approvalsInsights,
  branchInsights,
  counterInsights,
  deliveryInsights,
  moneyInsights,
  prioritiesInsights,
  salesInsights,
  sortInsights,
  stockInsights,
  type WorkRow,
} from "./widget-insight-rules";
import { WidgetInsightsService, mergeDays, monthElapsed } from "./widget-insights.service";

const NOW = new Date("2026-12-20T10:00:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();

const row = (overrides: Partial<WorkRow> = {}): WorkRow => ({
  branchId: "b1",
  branchName: "Colombo",
  kind: "batch.expiry_review",
  title: "Isolate expired stock",
  overdue: true,
  approval: false,
  createdAt: daysAgo(40),
  dueAt: daysAgo(35),
  hasAssignee: true,
  canAssign: true,
  ...overrides,
});

describe("prioritiesInsights", () => {
  it("names a pile of overdue tasks of one kind, with the oldest", () => {
    const rows = [row(), row(), row(), row({ kind: "transfer.ship", title: "Ship", dueAt: daysAgo(1) })];
    const [first] = prioritiesInsights({ scope: "branch", rows, now: NOW, overdueWeekAgo: null });
    expect(first.headline).toBe("3 of the 4 overdue tasks are expiry checks.");
    expect(first.detail).toBe("The oldest is 35 days late.");
    expect(first.action.href).toBe("/dashboard?work=branch&filter=overdue");
  });

  it("counts overdue tasks nobody is assigned to, only where the viewer may assign", () => {
    const rows = [row({ hasAssignee: false }), row({ hasAssignee: false, canAssign: false })];
    const ids = prioritiesInsights({ scope: "branch", rows, now: NOW, overdueWeekAgo: null });
    expect(ids.find((i) => i.id === "priorities.unassigned")?.headline).toBe(
      "1 overdue task has nobody assigned.",
    );
  });

  it("flags decisions waiting more than two days", () => {
    const rows = [
      row({ overdue: false, approval: true, createdAt: daysAgo(3) }),
      row({ overdue: false, approval: true, createdAt: daysAgo(1) }),
    ];
    const found = approvalsInsights({ scope: "branches", rows, now: NOW });
    expect(found).toHaveLength(1);
    expect(found[0].headline).toBe("1 decision has waited more than 2 days.");
    expect(found[0].action.href).toBe("/dashboard?work=branches&filter=approvals");
  });

  it("points at the branch holding most of the overdue work", () => {
    const rows = [
      row({ branchId: "k", branchName: "Kandy", kind: "a.x" }),
      row({ branchId: "k", branchName: "Kandy", kind: "b.x" }),
      row({ branchId: "m", branchName: "Matale", kind: "c.x" }),
    ];
    const found = prioritiesInsights({ scope: "branches", rows, now: NOW, overdueWeekAgo: null });
    expect(found.map((i) => i.headline)).toContain("Kandy has 2 of the 3 overdue tasks.");
  });

  it("tells good news when overdue work fell over the week", () => {
    const found = prioritiesInsights({ scope: "branch", rows: [row()], now: NOW, overdueWeekAgo: 8 });
    expect(found[found.length - 1]).toMatchObject({ tone: "good", headline: "Overdue tasks fell from 8 to 1 this week." });
  });

  it("says nothing when nothing is overdue or waiting", () => {
    expect(
      prioritiesInsights({ scope: "branch", rows: [row({ overdue: false })], now: NOW, overdueWeekAgo: null }),
    ).toEqual([]);
  });
});

describe("salesInsights", () => {
  const week = (values: number[], start = 14) =>
    values.map((value, i) => ({ date: `2026-12-${String(start + i).padStart(2, "0")}`, value }));

  it("finds full days below last week, ignoring today", () => {
    const found = salesInsights({
      scope: "branch",
      days: week([100, 100, 100, 80, 80, 80, 1]),
      previous: week([100, 100, 100, 100, 100, 100, 100], 7),
      month: null,
      branches: [],
    });
    expect(found[0]).toMatchObject({
      id: "sales.below-last-week",
      headline: "Sales were below last week for 3 days running.",
      detail: "20% down on the same days last week.",
    });
  });

  it("warns when a branch has recorded no sales since an earlier day", () => {
    const found = salesInsights({
      scope: "branch",
      days: week([100, 90, 80, 70, 60, 0, 0]),
      previous: week([0, 0, 0, 0, 0, 0, 0], 7),
      month: null,
      branches: [],
    });
    expect(found[0]).toMatchObject({ tone: "risk", headline: "No sales recorded since Friday 18 Dec." });
  });

  it("projects the month against target", () => {
    const found = salesInsights({
      scope: "branch",
      days: [],
      previous: [],
      month: { sales: 500_000, target: 1_000_000, elapsed: 0.6, label: "December" },
      branches: [],
    });
    expect(found[0].headline).toBe("At this pace December ends at 83% of target.");
    expect(found[0].detail).toBe("About LKR 166,667 short.");
  });

  it("calls out one branch falling while the others grow", () => {
    const found = salesInsights({
      scope: "branches",
      days: [],
      previous: [],
      month: null,
      branches: [
        { name: "Matale", current: 82, previous: 100 },
        { name: "Kandy", current: 112, previous: 100 },
      ],
    });
    expect(found[0].headline).toBe("Matale fell 18% in the last 6 days");
    expect(found[0].detail).toBe("while Kandy grew 12%, against the same days last week.");
  });
});

describe("stockInsights", () => {
  const base = {
    scope: "branch" as const,
    lowNoOrder: 0,
    shortWithOrder: 0,
    overduePos: 0,
    controlledLow: 0,
    controlledNearExpiry: 0,
    attention: null,
    stockoutDemand: null,
    expiring: null,
    dead: null,
  };

  it("puts controlled drugs first", () => {
    const found = stockInsights({ ...base, lowNoOrder: 9, controlledLow: 2 });
    expect(found.map((i) => i.id)).toEqual(["stock.controlled", "stock.low-no-order"]);
    expect(found[0].detail).toBe("2 low.");
  });

  it("reports what out-of-stock items sold and the stock values", () => {
    const found = stockInsights({
      ...base,
      stockoutDemand: { items: 4, units: 120, top: "Panadol 500" },
      expiring: { value: 84_000, batches: 14 },
      dead: { value: 260_000, items: 32 },
    });
    expect(found.map((i) => i.headline)).toEqual([
      "4 out-of-stock items sold 120 units in the last 4 weeks.",
      "LKR 84,000 of stock expires in the next 30 days.",
      "Dead stock ties up LKR 260,000.",
    ]);
  });

  it("links short items to late orders when there are some", () => {
    const [found] = stockInsights({ ...base, shortWithOrder: 3, overduePos: 1 });
    expect(found.detail).toBe("1 order is past the expected delivery date.");
    expect(found.action.href).toBe("/purchasing?status=overdue");
  });

  it("compares stock problems with a week ago", () => {
    expect(stockInsights({ ...base, attention: { now: 26, before: 18 } })[0].headline).toBe(
      "Stock problems rose from 18 to 26 this week.",
    );
    expect(stockInsights({ ...base, attention: { now: 18, before: 26 } })[0].tone).toBe("good");
    expect(stockInsights({ ...base, attention: { now: 20, before: 18 } })).toEqual([]);
  });
});

describe("moneyInsights", () => {
  const base = {
    payablesOverdue: 0,
    payablesNextSevenDays: 0,
    averageDailySales: 65_000,
    receivablesOver60: 0,
    oldCredit: null,
    creditShare: null,
    margin: null,
    canViewInvoices: true,
  };

  it("sizes supplier dues against takings", () => {
    const [found] = moneyInsights({ ...base, payablesOverdue: 182_000, payablesNextSevenDays: 410_000 });
    expect(found.headline).toBe("LKR 182,000 to suppliers is overdue.");
    expect(found.detail).toBe("LKR 410,000 more falls due this week, about 9 days of takings in all.");
  });

  it("names who owes the most of the old credit", () => {
    const [found] = moneyInsights({
      ...base,
      receivablesOver60: 31_200,
      oldCredit: { customers: 3, top: { name: "Amal Perera", amount: 14_500 } },
    });
    expect(found.detail).toBe("3 customers. Amal Perera owes the most, LKR 14,500.");
  });

  it("notices credit taking a bigger share and a low margin", () => {
    const found = moneyInsights({
      ...base,
      creditShare: { today: 0.15, month: 0.08, todayTotal: 50_000 },
      margin: { today: 18, todayRevenue: 50_000, last30: 24.2 },
    });
    expect(found.map((i) => i.id)).toEqual(["money.margin-low", "money.credit-share"]);
  });

  it("keeps quiet about margin on a slow morning", () => {
    expect(moneyInsights({ ...base, margin: { today: 5, todayRevenue: 2_000, last30: 24 } })).toEqual([]);
  });
});

describe("branchInsights", () => {
  it("names the branch furthest behind its target, and branches without one", () => {
    const found = branchInsights({
      rows: [
        { id: "m", name: "Matale", monthSales: 410, target: 1000 },
        { id: "k", name: "Kandy", monthSales: 750, target: 1000 },
        { id: "c", name: "Colombo", monthSales: 600, target: null },
      ],
      elapsed: 0.65,
      monthLabel: "December",
      canSetTargets: true,
      silent: [{ name: "Kandy", hours: 3 }],
      transfers: { count: 2, receiver: "Kandy", donor: "Colombo" },
    });
    expect(found[0].headline).toBe("Matale is at 41% of its December target with 65% of the month gone.");
    expect(found[0].detail).toBe("At this pace it ends near 63%.");
    expect(found.map((i) => i.id)).toEqual([
      "branches.behind.m",
      "branches.no-target",
      "branches.counters-silent",
      "branches.transfers",
    ]);
  });
});

describe("counter and delivery insights", () => {
  it("reports unsent sales and cash differences", () => {
    const found = counterInsights({
      unsent: { sales: 2, totalMinor: 1_430_000, counters: 1, oldestMinutes: 45 },
      shortShifts: [{ shiftNumber: "S-0412", varianceMinor: -215_000 }],
    });
    expect(found.map((i) => i.headline)).toEqual([
      "2 sales worth LKR 14,300 haven't reached the server.",
      "Shift S-0412 closed LKR 2,150 short.",
    ]);
  });

  it("names the latest delivery", () => {
    expect(
      deliveryInsights({ late: [{ supplier: "Hemas", daysLate: 4 }, { supplier: "Emerchemie", daysLate: 1 }] })[0]
        .detail,
    ).toBe("The oldest, from Hemas, is 4 days past its expected date.");
  });
});

describe("helpers", () => {
  it("orders by tone and keeps rule order inside a tone", () => {
    const make = (id: string, tone: "risk" | "attention" | "info" | "good") => ({
      id,
      tone,
      headline: id,
      detail: "",
      action: { label: "", href: "" },
      why: "",
    });
    expect(
      sortInsights([make("a", "good"), make("b", "attention"), make("c", "risk"), make("d", "attention")]).map(
        (i) => i.id,
      ),
    ).toEqual(["c", "b", "d", "a"]);
  });

  it("adds branch series day by day", () => {
    expect(
      mergeDays([
        [{ date: "d1", value: 1 }, { date: "d2", value: 2 }],
        [{ date: "d1", value: 10 }, { date: "d2", value: 20 }],
      ]),
    ).toEqual([{ date: "d1", value: 11 }, { date: "d2", value: 22 }]);
  });

  it("measures the month in the business's time zone", () => {
    // 20 Dec, 15:30 in Colombo: 19 days and 15 hours of 31.
    expect(monthElapsed("Asia/Colombo", NOW)).toBeCloseTo((19 + 15 / 24) / 31, 3);
  });
});

describe("overdue trend history", () => {
  it("keeps each person's count apart, so one viewer never overwrites another's", async () => {
    const upsert = jest.fn().mockResolvedValue(undefined);
    const findMany = jest.fn().mockResolvedValue([{ day: new Date("2026-12-13T00:00:00Z"), overdue: 6 }]);
    const db = { dailyWorkOverdueCount: { upsert, findMany } };
    const service = new WidgetInsightsService(
      db as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const branches = [{ id: "b1", name: "Colombo", timezone: "Asia/Colombo" }];
    const before = await (
      service as unknown as {
        overdueTrend: (t: string, u: string, b: typeof branches, r: WorkRow[], n: Date) => Promise<number | null>;
      }
    ).overdueTrend("t1", "user-1", branches, [row(), row({ overdue: false })], NOW);
    expect(before).toBe(6);
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tenantId_branchId_userId_day: expect.objectContaining({ tenantId: "t1", branchId: "b1", userId: "user-1" }) },
        create: expect.objectContaining({ userId: "user-1", overdue: 1 }),
        update: { overdue: 1 },
      }),
    );
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ userId: "user-1", branchId: "b1" }) }),
    );
  });
});

describe("widget insights cache", () => {
  const user = { tenantId: "t1", userId: "user-1" } as never;
  const answer = { asOf: NOW.toISOString(), scope: "branch", branches: 1, widgets: {} } as const;
  const make = () => {
    const service = new WidgetInsightsService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const compute = jest.fn();
    (service as unknown as { compute: typeof compute }).compute = compute;
    return { service, compute };
  };
  afterEach(() => jest.useRealTimers());

  it("answers a second ask from the first, also while the first is still being worked out", async () => {
    const { service, compute } = make();
    let finish: (value: typeof answer) => void = () => undefined;
    compute.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const first = service.read(user, "b1", "branch");
    const second = service.read(user, "b1", "branch");
    finish(answer);
    await expect(first).resolves.toBe(answer);
    await expect(second).resolves.toBe(answer);
    await expect(service.read(user, "b1", "branch")).resolves.toBe(answer);
    expect(compute).toHaveBeenCalledTimes(1);
  });

  it("keeps each person, branch and scope apart", async () => {
    const { service, compute } = make();
    compute.mockResolvedValue(answer);
    await service.read(user, "b1", "branch");
    await service.read(user, "b2", "branch");
    await service.read(user, "b1", "branches");
    await service.read({ tenantId: "t1", userId: "user-2" } as never, "b1", "branch");
    expect(compute).toHaveBeenCalledTimes(4);
  });

  it("works the notes out again after a minute", async () => {
    jest.useFakeTimers({ now: NOW });
    const { service, compute } = make();
    compute.mockResolvedValue(answer);
    await service.read(user, "b1", "branch");
    jest.setSystemTime(new Date(NOW.getTime() + 61_000));
    await service.read(user, "b1", "branch");
    expect(compute).toHaveBeenCalledTimes(2);
  });

  it("never keeps a refusal or a failure", async () => {
    const { service, compute } = make();
    compute.mockRejectedValueOnce(new Error("no access")).mockResolvedValue(answer);
    await expect(service.read(user, "b1", "branch")).rejects.toThrow("no access");
    await expect(service.read(user, "b1", "branch")).resolves.toBe(answer);
    expect(compute).toHaveBeenCalledTimes(2);
  });
});
