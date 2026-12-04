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
    priorityAuto: 2,
    priorityOverride: null,
    requester: null,
    assignee: null,
    assignedBy: null,
    assignedAt: null,
    assignmentVersion: 0,
    canAssign: false,
    team: false,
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

  it("sorts blocked rows after all non-blocked rows across branches", () => {
    const blockedB = item({ id: "po:blocked-b", branchId: "branch-b", blocked: true, overdue: true });
    const overdueA = item({
      id: "po:overdue-a",
      branchId: "branch-a",
      blocked: false,
      overdue: true,
      dueAt: "2026-12-01T12:00:00.000Z",
      priority: 0,
    });
    const calmB = item({
      id: "po:calm-b",
      branchId: "branch-b",
      blocked: false,
      overdue: false,
      dueAt: "2026-12-10T12:00:00.000Z",
      priority: 2,
    });
    const blockedA = item({ id: "po:blocked-a", branchId: "branch-a", blocked: true, overdue: false });
    const sorted = sortDailyWorkItems([blockedB, calmB, blockedA, overdueA]);
    expect(sorted.map((row) => row.id)).toEqual(["po:overdue-a", "po:calm-b", "po:blocked-b", "po:blocked-a"]);
    expect(compareDailyWorkItems(blockedB, overdueA)).toBeGreaterThan(0);
  });
});