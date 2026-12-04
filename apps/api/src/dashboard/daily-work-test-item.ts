import type { DailyWorkItem } from "@pharmaceylon/shared";

/** Minimal Daily work row for API unit tests after W11 #145 fields were added. */
export function stubDailyWorkItem(
  overrides: Partial<DailyWorkItem> & Pick<DailyWorkItem, "id">,
): DailyWorkItem {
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
    ...overrides,
  };
}

export const emptyDailyWorkCounts = {
  all: 0,
  mine: 0,
  team: 0,
  approvals: 0,
  overdue: 0,
  counter: 0,
  blocked: 0,
} as const;