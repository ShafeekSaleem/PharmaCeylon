import recoveryFixtures from "@pharmaceylon/shared/fixtures/daily-work-items-w11-sales-recovery.json";
import type { DailyWorkItem, DailyWorkResponse } from "@pharmaceylon/shared";
import {
  isSalesRecoveryDailyWorkKind,
  visibleDailyWorkResponse,
} from "./daily-work-visibility";

const baseItem: DailyWorkItem = {
  id: "hold:1",
  kind: "held_sale.resume",
  where: "web",
  category: "counter",
  title: "Resume held sale",
  detail: "Waiting",
  reference: "H-1",
  status: "held",
  href: "/pos",
  action: "Open",
  createdAt: "2026-11-20T09:00:00.000Z",
  dueAt: null,
  owner: "Cashier",
  mine: true,
  approval: false,
  blocked: false,
  overdue: false,
  priority: 1,
};

function response(
  items: DailyWorkItem[],
  counts: DailyWorkResponse["counts"],
): DailyWorkResponse {
  return {
    items,
    total: items.length,
    page: 1,
    pageSize: 25,
    counts,
    categories: { counter: items.filter((i) => i.category === "counter").length },
    asOf: "2026-11-20T12:00:00.000Z",
    timezone: "Asia/Colombo",
    branchName: "Main",
    counterLive: false,
  };
}

describe("sales recovery daily work visibility", () => {
  const recovery = recoveryFixtures as DailyWorkItem[];

  it("recognises the three W11 recovery kinds", () => {
    for (const item of recovery) {
      expect(isSalesRecoveryDailyWorkKind(item.kind)).toBe(true);
    }
    expect(isSalesRecoveryDailyWorkKind("held_sale.resume")).toBe(false);
  });

  it("leaves manager responses unchanged", () => {
    const data = response([...recovery, baseItem], {
      all: 4,
      mine: 1,
      approvals: 0,
      overdue: 0,
      counter: 0,
    });
    expect(visibleDailyWorkResponse(data, true)).toBe(data);
  });

  it("leaves recovery rows visible until permissions have loaded", () => {
    const data = response([...recovery, baseItem], {
      all: 4,
      mine: 1,
      approvals: 0,
      overdue: 0,
      counter: 0,
    });
    expect(visibleDailyWorkResponse(data, false, false)).toBe(data);
  });

  it("strips recovery rows, counts and categories for cashiers", () => {
    const data = response([...recovery, baseItem], {
      all: 4,
      mine: 1,
      approvals: 0,
      overdue: 0,
      counter: 0,
    });
    const visible = visibleDailyWorkResponse(data, false);
    expect(visible.items).toEqual([baseItem]);
    expect(visible.total).toBe(1);
    expect(visible.counts.all).toBe(1);
    expect(visible.categories.counter).toBe(1);
  });
});