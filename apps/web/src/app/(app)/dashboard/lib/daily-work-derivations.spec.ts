import type { DailyWorkItem } from "@pharmaceylon/shared";
import {
  workCategoryLabel,
  blockedUnblockLabel,
  BLOCKED_REASON_LABEL,
  priorityReason,
  taskStage,
} from "./daily-work-derivations";
import { formatWorkDeadline as deadlineFmt } from "./daily-work-deadline";

const base: DailyWorkItem = {
  id: "1",
  kind: "purchase_order.approve",
  where: "web",
  category: "purchasing",
  title: "Review order",
  detail: "Supplier",
  reference: "PO-1",
  status: "pending_approval",
  href: "/purchasing",
  action: "Review order",
  createdAt: "2026-12-01T10:00:00Z",
  dueAt: "2026-12-03T18:29:59.999Z",
  owner: "You",
  mine: true,
  approval: true,
  blocked: false,
  overdue: false,
  priority: 2,
};

describe("daily work derivations", () => {
  it("labels date-only deadlines as end of day in Sri Lanka time", () => {
    const formatted = deadlineFmt(base, "Asia/Colombo", "2026-12-02T12:00:00Z");
    expect(formatted.primary).toContain("end of day");
    expect(formatted.secondary).toBe("Sri Lanka time");
  });

  it("builds who-can-unblock copy from approval permission key", () => {
    expect(BLOCKED_REASON_LABEL).toBe("Your request needs another approver.");
    expect(
      blockedUnblockLabel(
        { ...base, kind: "goods_return.approve", blocked: true },
        "Colombo",
      ),
    ).toBe("Another user · returns.approve at Colombo");
    expect(
      blockedUnblockLabel(
        { ...base, kind: "purchase_order.approve", blocked: true },
        "Kandy",
      ),
    ).toBe("Another user · purchasing.approve at Kandy");
  });

  it("derives approver needed for blocked rows", () => {
    expect(
      priorityReason(
        { ...base, blocked: true },
        "2026-12-02T12:00:00Z",
        "Asia/Colombo",
      ).label,
    ).toBe("Approver needed");
  });

  it("maps blocked items to blocked task stage", () => {
    expect(taskStage({ ...base, blocked: true })).toBe("blocked");
  });

  describe("onboarding steps (W8 #70)", () => {
    const setup: DailyWorkItem = {
      ...base,
      id: "setup:branch:enroll_counter",
      kind: "setup.enroll_counter",
      category: "setup",
      status: "to_do",
      dueAt: null,
      approval: false,
      mine: false,
      priority: 2,
    };

    it("names the category and the reason, whatever the age or branch", () => {
      expect(workCategoryLabel("setup")).toBe("Getting started");
      expect(priorityReason(setup, "2026-12-04T10:00:00Z", "Asia/Colombo")).toEqual({
        label: "Setup step",
        tone: "neutral",
      });
    });

    it("is ready to do, not a decision, preparation or recovery", () => {
      expect(taskStage(setup)).toBe("ready");
    });
  });

  it("treats an offline permission that isn't renewing as counter recovery work", () => {
    const renew: DailyWorkItem = {
      ...base,
      kind: "offline_permission.renew",
      category: "counter",
      approval: false,
      mine: false,
      status: "ending",
      dueAt: "2026-12-02T13:00:00Z",
    };
    expect(taskStage(renew)).toBe("recovery");
  });
});
