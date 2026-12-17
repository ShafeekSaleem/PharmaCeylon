import { BadRequestException } from "@nestjs/common";
import type { DailyWorkAssigneeCandidate } from "@pharmaceylon/shared";
import { closeTaskNotices } from "../audit/task-notices";
import {
  lateDecisionHours,
  lateDecisionNotification,
  withoutTaskNotices,
  workAssignedEventKey,
} from "../notifications/notifications.service";
import { comparePickerCandidates, withAssigneeFacts } from "./daily-work-assignee-facts";
import { assignmentExtras } from "./daily-work-assignment.service";
import { autoPriority } from "./daily-work-priority-rules";

const NOW = new Date("2026-12-17T06:00:00.000Z");
const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000);
const daysAhead = (days: number) => new Date(NOW.getTime() + days * 86_400_000);

describe("Daily work phase 2: automatic priority", () => {
  const base = {
    kind: "transfer.ship",
    approval: false,
    blocked: false,
    createdAt: NOW,
    dueAt: null,
    priorityAuto: 2,
  };

  it("puts customer money first", () => {
    expect(autoPriority({ ...base, kind: "sale_refund.approve" }, NOW)).toEqual({
      priority: 0,
      reason: "Customer money waiting",
    });
  });

  it("raises stock that expires soon", () => {
    const expiry = { ...base, kind: "batch.expiry_review" };
    expect(autoPriority({ ...expiry, dueAt: daysAhead(5) }, NOW).priority).toBe(1);
    expect(autoPriority({ ...expiry, dueAt: daysAhead(20), priorityAuto: 3 }, NOW)).toEqual({
      priority: 2,
      reason: "Expires within 30 days",
    });
    expect(autoPriority({ ...expiry, dueAt: daysAhead(60) }, NOW)).toEqual({
      priority: 2,
      reason: null,
    });
  });

  it("raises a decision left waiting past the pharmacy's hours, unless it is blocked", () => {
    const decision = { ...base, kind: "purchase_order.approve", approval: true };
    expect(autoPriority({ ...decision, createdAt: hoursAgo(25) }, NOW)).toEqual({
      priority: 1,
      reason: "Waiting over 24 h",
    });
    expect(autoPriority({ ...decision, createdAt: hoursAgo(25) }, NOW, 48).priority).toBe(2);
    expect(
      autoPriority({ ...decision, createdAt: hoursAgo(25), blocked: true }, NOW).priority,
    ).toBe(2);
  });

  it("never lowers what the source says, and names a controlled drug", () => {
    expect(
      autoPriority(
        { ...base, kind: "batch.expiry_review", dueAt: daysAhead(5), priorityAuto: 0 },
        NOW,
      ),
    ).toEqual({ priority: 0, reason: null });
    expect(
      autoPriority({ ...base, kind: "held_adjustment.approve", priorityAuto: 0 }, NOW),
    ).toEqual({
      priority: 0,
      reason: "Controlled drug",
    });
  });
});

describe("Daily work phase 2: the people picker", () => {
  const person = (over: Partial<DailyWorkAssigneeCandidate>): DailyWorkAssigneeCandidate => ({
    id: "x",
    name: "X",
    role: "Pharmacist",
    eligible: true,
    reason: null,
    ...over,
  });

  it("adds shift, open tasks and when they last did this kind of task", () => {
    const [row] = withAssigneeFacts(
      [person({ id: "a" })],
      {
        onShift: new Set(["a"]),
        inToday: new Set(["a"]),
        openTasks: new Map([["a", 3]]),
        lastDidAt: new Map([["a", NOW]]),
      },
      "me",
    );
    expect(row).toMatchObject({
      self: false,
      onShift: true,
      inToday: false,
      openTasks: 3,
      lastDidAt: NOW.toISOString(),
    });
  });

  it("orders you, then on shift, in today, fewer open tasks, most recent, then by name", () => {
    const rows = [
      person({ id: "out", name: "Zed", eligible: false, reason: "missing_permission" }),
      person({ id: "away", name: "Amal" }),
      person({ id: "today", name: "Bimal", inToday: true }),
      person({ id: "busy", name: "Chamal", onShift: true, openTasks: 4 }),
      person({ id: "free", name: "Dilan", onShift: true, openTasks: 1 }),
      person({
        id: "recent",
        name: "Eranga",
        onShift: true,
        openTasks: 1,
        lastDidAt: NOW.toISOString(),
      }),
      person({ id: "me", name: "Shafeek", self: true }),
    ];
    expect([...rows].sort(comparePickerCandidates).map((row) => row.id)).toEqual([
      "me",
      "recent",
      "free",
      "busy",
      "today",
      "away",
      "out",
    ]);
  });
});

describe("Daily work phase 2: note and due time", () => {
  const now = NOW.getTime();

  it("tidies the note and keeps a due time that is ahead", () => {
    const due = daysAhead(1).toISOString();
    expect(
      assignmentExtras({ assigneeId: "u", note: "  call \n first ", dueAt: due }, now),
    ).toEqual({
      note: "call first",
      dueAt: new Date(due),
    });
    expect(assignmentExtras({ assigneeId: "u", note: "   " }, now)).toEqual({
      note: null,
      dueAt: null,
    });
  });

  it("drops both when the task is taken off", () => {
    expect(assignmentExtras({ assigneeId: null, note: "x", dueAt: "nonsense" }, now)).toEqual({
      note: null,
      dueAt: null,
    });
  });

  it("refuses a due time in the past or more than 60 days ahead", () => {
    expect(() =>
      assignmentExtras({ assigneeId: "u", dueAt: hoursAgo(1).toISOString() }, now),
    ).toThrow(BadRequestException);
    expect(() =>
      assignmentExtras({ assigneeId: "u", dueAt: daysAhead(61).toISOString() }, now),
    ).toThrow(BadRequestException);
    expect(() => assignmentExtras({ assigneeId: "u", note: "x".repeat(201) }, now)).toThrow(
      BadRequestException,
    );
  });
});

describe("Daily work phase 2: alerts", () => {
  it("closes a document's task alerts when its step is finished", async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 2 });
    await closeTaskNotices(
      { notification: { updateMany } } as never,
      { tenantId: "t", eventName: "purchase_order.approved", entityId: "po-1" },
      NOW,
    );
    expect(updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({ tenantId: "t", entityId: "po-1", resolvedAt: null }),
      data: { resolvedAt: NOW, readAt: NOW },
    });
    const keys = JSON.stringify(updateMany.mock.calls[0]![0].where.OR);
    for (const mark of [":work:", ":work-assigned:", ":work-late:", "event:escalation:"]) {
      expect(keys).toContain(mark);
    }
  });

  it("leaves alerts alone for other events and for clients without notifications", async () => {
    const updateMany = jest.fn();
    await closeTaskNotices({ notification: { updateMany } } as never, {
      tenantId: "t",
      eventName: "purchase_order.created",
      entityId: "po-1",
    });
    expect(updateMany).not.toHaveBeenCalled();
    await expect(
      closeTaskNotices({} as never, {
        tenantId: "t",
        eventName: "purchase_order.approved",
        entityId: "po-1",
      }),
    ).resolves.toBeUndefined();
  });

  it("keeps New task notices off the phone's Alerts tab", () => {
    expect(withoutTaskNotices("exclude")).toEqual({
      NOT: [{ dedupeKey: { contains: ":work:" } }, { dedupeKey: { contains: ":work-assigned:" } }],
    });
    expect(withoutTaskNotices(undefined)).toEqual({});
    expect(workAssignedEventKey("po:1", NOW)).toBe(`work-assigned:po:1:${NOW.toISOString()}`);
  });

  it("reminds the owner after the later of the two times, with no amounts", () => {
    expect(lateDecisionHours(null)).toBe(48);
    expect(lateDecisionHours({ workDecisionRaiseHours: 72, workDecisionAlertHours: 48 })).toBe(72);
    const notice = lateDecisionNotification(
      {
        id: "po:abc",
        kind: "purchase_order.approve",
        category: "purchasing",
        title: "Approve PO",
        reference: "PO-0142",
        action: "Review",
        href: "/purchasing/orders/abc",
        where: "web",
      } as never,
      "b1",
      48,
    );
    expect(notice).toMatchObject({
      dedupeKey: "operational:b1:work-late:po:abc",
      title: "Still waiting: Approve PO PO-0142",
      message: "Nobody has decided this for over 2 days.",
      entityType: "purchase_order",
      entityId: "abc",
      requiresAction: false,
    });
    expect(notice.dedupeKey).not.toContain(":work:");
  });
});
