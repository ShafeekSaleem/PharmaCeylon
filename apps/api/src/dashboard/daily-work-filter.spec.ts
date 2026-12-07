import type { DailyWorkItem } from "@pharmaceylon/shared";
import {
  earliestDueAt,
  isWorkScopeTruncated,
  matchesOverviewFilters,
  matchesWorkFilter,
} from "./daily-work-filter";
import { stubDailyWorkItem } from "./daily-work-test-item";

const base = stubDailyWorkItem({
  id: "x",
  approval: true,
  blocked: true,
});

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
describe("matchesOverviewFilters (W11 #145)", () => {
  const row = {
    category: "purchasing",
    kind: "purchase_order.approve",
    status: "pending_approval",
    approval: true,
    blocked: false,
    overdue: false,
    priority: 2,
    dueAt: "2026-12-07T12:00:00.000Z",
  } as unknown as DailyWorkItem;
  const asOf = "2026-12-07T03:00:00.000Z";

  it("matches when no filter is set", () => {
    expect(matchesOverviewFilters(row, {}, asOf, "Asia/Colombo")).toBe(true);
  });

  it("matches any listed module, stage and urgency", () => {
    expect(
      matchesOverviewFilters(
        row,
        { modules: ["transfers", "purchasing"], stages: ["pending_decision"], urgencies: ["due_today"] },
        asOf,
        "Asia/Colombo",
      ),
    ).toBe(true);
    expect(matchesOverviewFilters(row, { modules: ["transfers"] }, asOf, "Asia/Colombo")).toBe(false);
    expect(matchesOverviewFilters(row, { stages: ["ready"] }, asOf, "Asia/Colombo")).toBe(false);
    expect(matchesOverviewFilters(row, { urgencies: ["overdue"] }, asOf, "Asia/Colombo")).toBe(false);
  });

  it("reads 'today' in the branch's own time zone", () => {
    // 20:00 UTC on 7 Dec is 8 Dec in Colombo but still 7 Dec in London.
    const late = { ...row, dueAt: "2026-12-07T20:00:00.000Z" } as DailyWorkItem;
    const noonUtc = "2026-12-07T12:00:00.000Z";
    expect(matchesOverviewFilters(late, { urgencies: ["due_today"] }, noonUtc, "Europe/London")).toBe(true);
    expect(matchesOverviewFilters(late, { urgencies: ["due_today"] }, noonUtc, "Asia/Colombo")).toBe(false);
  });
});
