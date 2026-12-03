import { earliestDueAt, isWorkScopeTruncated, matchesWorkFilter } from "./daily-work-filter";
import type { DailyWorkItem } from "@pharmaceylon/shared";

const base: DailyWorkItem = {
  id: "x",
  kind: "purchase_order.approve",
  where: "web",
  category: "purchasing",
  title: "t",
  detail: "d",
  reference: "r",
  status: "s",
  href: "/",
  action: "a",
  createdAt: "2026-01-01T00:00:00.000Z",
  dueAt: null,
  owner: "o",
  mine: false,
  approval: true,
  blocked: true,
  overdue: false,
  priority: 2,
};

describe("daily-work-filter", () => {
  it("keeps approvals out of blocked rows", () => {
    expect(matchesWorkFilter({ ...base, approval: true, blocked: true }, "approvals")).toBe(false);
    expect(matchesWorkFilter({ ...base, approval: true, blocked: false }, "approvals")).toBe(true);
  });

  it("picks the earliest dueAt and ignores rows without one", () => {
    expect(earliestDueAt([])).toBeNull();
    expect(
      earliestDueAt([
        { dueAt: null },
        { dueAt: "2026-03-01T00:00:00.000Z" },
        { dueAt: "2026-02-01T00:00:00.000Z" },
      ]),
    ).toBe("2026-02-01T00:00:00.000Z");
  });

  it("detects truncation from cap or filter counts", () => {
    expect(isWorkScopeTruncated(2, 3, 2, 3)).toBe(true);
    expect(isWorkScopeTruncated(3, 3, 3, 3)).toBe(false);
    expect(isWorkScopeTruncated(5, 2, 10, 10)).toBe(false);
  });
});