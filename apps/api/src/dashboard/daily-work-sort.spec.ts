import type { DailyWorkItem } from "@pharmaceylon/shared";
import { compareDailyWorkItems, sortDailyWorkItems } from "./daily-work-sort";

function item(
  overrides: Partial<DailyWorkItem> & Pick<DailyWorkItem, "id">,
): DailyWorkItem {
  return {
    kind: "purchase_order.approve",
    where: "web",
    category: "purchasing",
    title: "T",
    detail: "D",
    reference: "R",
    status: "pending_approval",
    href: "/purchasing",
    action: "Review",
    createdAt: "2026-12-01T10:00:00.000Z",
    dueAt: null,
    owner: "X",
    mine: false,
    approval: false,
    blocked: false,
    overdue: false,
    priority: 2,
    ...overrides,
  };
}

describe("daily work merge sort", () => {
  it("sorts overdue rows before non-overdue across branches when priorities match", () => {
    const overdueBranchB = item({
      id: "po:b",
      branchId: "branch-b",
      overdue: true,
      dueAt: "2026-12-01T12:00:00.000Z",
      priority: 2,
    });
    const dueLaterBranchA = item({
      id: "po:a",
      branchId: "branch-a",
      overdue: false,
      dueAt: "2026-12-05T12:00:00.000Z",
      priority: 2,
    });
    const sorted = sortDailyWorkItems([dueLaterBranchA, overdueBranchB]);
    expect(sorted[0].id).toBe("po:b");
  });

  it("keeps blocked rows ahead of unblocked rows at the same overdue tier", () => {
    const blocked = item({ id: "po:1", blocked: true, overdue: true });
    const overdue = item({ id: "po:2", blocked: false, overdue: true });
    expect(compareDailyWorkItems(blocked, overdue)).toBeLessThan(0);
  });
});