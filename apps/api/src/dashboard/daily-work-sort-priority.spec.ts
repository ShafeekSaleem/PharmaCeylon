import type { DailyWorkItem } from "@pharmaceylon/shared";
import { sortDailyWorkItems } from "./daily-work-sort";

function row(overrides: Partial<DailyWorkItem> & { id: string }): DailyWorkItem {
  return {
    kind: "purchase_order.approve",
    where: "web",
    category: "purchasing",
    title: "T",
    detail: "D",
    reference: "R",
    status: "pending",
    href: "/purchasing",
    action: "Review",
    createdAt: "2026-12-01T10:00:00.000Z",
    dueAt: null,
    owner: "Branch approvers",
    mine: false,
    team: false,
    approval: true,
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
    canAssign: true,
    ...overrides,
  };
}

describe("effective priority sorting", () => {
  it("orders manual urgent after overdue but before normal priority in the same blocked group", () => {
    const manualUrgent = row({
      id: "b",
      priority: 0,
      priorityAuto: 2,
      priorityOverride: { level: 0, reason: "r", setBy: { id: "m", name: "M" }, setAt: "2026-12-01T10:00:00.000Z" },
    });
    const overdueNormal = row({ id: "a", overdue: true, priority: 2, priorityAuto: 2 });
    const sorted = sortDailyWorkItems([manualUrgent, overdueNormal]);
    expect(sorted.map((item) => item.id)).toEqual(["a", "b"]);
  });

  it("keeps blocked rows after ready rows regardless of manual priority", () => {
    const blockedUrgent = row({ id: "blocked", blocked: true, priority: 0, priorityAuto: 2 });
    const ready = row({ id: "ready", blocked: false, priority: 2, priorityAuto: 2 });
    const sorted = sortDailyWorkItems([blockedUrgent, ready]);
    expect(sorted.map((item) => item.id)).toEqual(["ready", "blocked"]);
  });
});