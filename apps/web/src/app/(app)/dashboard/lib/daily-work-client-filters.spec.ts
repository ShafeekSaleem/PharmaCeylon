import type { DailyWorkItem } from "@pharmaceylon/shared";
import {
  applyClientFilters,
  clientFiltersActive,
  EMPTY_CLIENT_FILTERS,
  pageClientFilteredItems,
} from "./daily-work-client-filters";

const base = (n: number, category: DailyWorkItem["category"]): DailyWorkItem =>
  ({
    id: `id-${n}`,
    kind: "purchase_order.approve",
    where: "web",
    category,
    title: `Task ${n}`,
    detail: "pending_approval",
    reference: `PO-${n}`,
    status: "pending_approval",
    href: "/purchasing",
    action: "Review",
    createdAt: "2026-12-01T10:00:00.000Z",
    dueAt: null,
    owner: "You",
    mine: true,
    approval: true,
    blocked: false,
    overdue: false,
    priority: 1,
  }) as DailyWorkItem;

describe("client filter paging", () => {
  const items = [
    ...Array.from({ length: 12 }, (_, i) => base(i, "purchasing")),
    ...Array.from({ length: 3 }, (_, i) => base(100 + i, "counter")),
  ];
  const asOf = "2026-12-03T12:00:00.000Z";
  const tz = "Asia/Colombo";

  it("filters the full loaded set before paging", () => {
    const filters = {
      ...EMPTY_CLIENT_FILTERS,
      modules: ["counter" as const],
    };
    expect(clientFiltersActive(filters)).toBe(true);
    const filtered = applyClientFilters(items, filters, asOf, tz);
    expect(filtered).toHaveLength(3);
    const page1 = pageClientFilteredItems(filtered, 1, 2);
    expect(page1).toHaveLength(2);
    expect(page1.every((i) => i.category === "counter")).toBe(true);
    const page2 = pageClientFilteredItems(filtered, 2, 2);
    expect(page2).toHaveLength(1);
  });

  it("ignores empty module selections", () => {
    const filters = { ...EMPTY_CLIENT_FILTERS, modules: [] };
    expect(applyClientFilters(items, filters, asOf, tz)).toHaveLength(items.length);
  });
});