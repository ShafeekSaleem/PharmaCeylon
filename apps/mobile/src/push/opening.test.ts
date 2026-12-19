import {
  createPendingOpen,
  pushNoticeText,
  pushSnoozePlan,
  routeAfterSnooze,
  routeForAlert,
} from "./opening";

const ID = "0b9f3c1e-2a4d-4c5e-9f00-123456789abc";

describe("opening a push (M2 #398 Phase 3 part 2)", () => {
  it("keeps a tap until the tabs take it, once", () => {
    const pending = createPendingOpen();
    const listener = jest.fn();
    pending.subscribe(listener);
    pending.tapped({ key: "push-1", isDefaultAction: true, data: { notificationId: ID } });
    expect(pending.peek()).toEqual({ id: ID, snooze: false });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(pending.take()).toEqual({ id: ID, snooze: false });
    expect(pending.take()).toBeNull();
    // The launching push is reported again by the listener: it isn't opened twice.
    pending.tapped({ key: "push-1", isDefaultAction: true, data: { notificationId: ID } });
    expect(pending.peek()).toBeNull();
  });

  it("ignores other buttons and pushes that aren't about an alert", () => {
    const pending = createPendingOpen();
    pending.tapped({ key: "a", isDefaultAction: false, data: { notificationId: ID } });
    pending.tapped({
      key: "c",
      isDefaultAction: false,
      actionId: "something-else",
      data: { notificationId: ID },
    });
    pending.tapped({ key: "b", isDefaultAction: true, data: { url: "https://x.test" } });
    expect(pending.peek()).toBeNull();
  });

  it("drops a waiting tap at sign-out", () => {
    const pending = createPendingOpen();
    pending.tapped({ key: "a", isDefaultAction: true, data: { notificationId: ID } });
    pending.clear();
    expect(pending.take()).toBeNull();
  });

  it("opens the decision screen for a decision, and the alert otherwise", () => {
    const approve = {
      type: "approve" as const,
      kind: "transfer.approve",
      entityId: "tr-1",
      branchId: "b1",
    };
    expect(routeForAlert({ id: ID, archivedAt: null, actions: [approve] })).toEqual({
      pathname: "/decide",
      params: { kind: "transfer.approve", id: "tr-1", branch: "b1" },
    });
    expect(
      routeForAlert({ id: ID, archivedAt: "2026-12-14T00:00:00Z", actions: [approve] }),
    ).toEqual({ pathname: "/alerts", params: { open: ID } });
    expect(routeForAlert({ id: ID, archivedAt: null, actions: [] })).toEqual({
      pathname: "/alerts",
      params: { open: ID },
    });
  });

  it("opens Work for a notice that stands for a task (17 Dec 2026)", () => {
    const task = { kind: "transfer.receive", where: "web", itemId: "transfer:tr-1" };
    expect(routeForAlert({ id: ID, archivedAt: null, actions: [], metadata: task })).toEqual({
      pathname: "/daily-work",
    });
    expect(
      routeForAlert({ id: ID, archivedAt: "2026-12-14T00:00:00Z", actions: [], metadata: task }),
    ).toEqual({ pathname: "/alerts", params: { open: ID } });
    expect(
      routeForAlert({ id: ID, archivedAt: null, actions: [], metadata: { ratio: 2 } }),
    ).toEqual({ pathname: "/alerts", params: { open: ID } });
  });

  it("opens a summary notice on its own day (phone plan Phase 3)", () => {
    const metadata = { digest: "morning", date: "2026-12-18" };
    expect(routeForAlert({ id: ID, archivedAt: null, actions: [], metadata })).toEqual({
      pathname: "/digest",
      params: { kind: "morning", date: "2026-12-18" },
    });
    expect(
      routeForAlert({ id: ID, archivedAt: "2026-12-19T00:00:00Z", actions: [], metadata }),
    ).toEqual({ pathname: "/alerts", params: { open: ID } });
  });

  it("opens the decision screen for a decision task's notice (Phase 2 item 6)", () => {
    const task = { kind: "goods_return.approve", where: "web", itemId: "return:r1" };
    expect(
      routeForAlert({ id: ID, archivedAt: null, actions: [], metadata: task, branchId: "b1" }),
    ).toEqual({
      pathname: "/decide",
      params: { kind: "goods_return.approve", id: "r1", branch: "b1" },
    });
    const prepared = { kind: "prepared_receipt.approve", where: "web", itemId: "prepared:p1" };
    expect(
      routeForAlert({ id: ID, archivedAt: null, actions: [], metadata: prepared, branchId: "b1" }),
    ).toEqual({
      pathname: "/decide",
      params: { kind: "prepared_receipt.approve", id: "p1", branch: "b1" },
    });
  });

  it("keeps a press of Snooze 1 h until unlock, like a tap (phone phase 2)", () => {
    const pending = createPendingOpen();
    pending.tapped({
      key: "push-2",
      isDefaultAction: false,
      actionId: "snooze-1h",
      data: { notificationId: ID },
    });
    expect(pending.take()).toEqual({ id: ID, snooze: true });
    pending.tapped({
      key: "push-2",
      isDefaultAction: false,
      actionId: "snooze-1h",
      data: { notificationId: ID },
    });
    expect(pending.peek()).toBeNull();
  });
});

describe("Snooze 1 h from a push (phone phase 2)", () => {
  const NOW = Date.parse("2026-12-19T09:00:00Z");
  const alert = {
    requiresAction: false,
    actions: [],
    archivedAt: null,
    snoozedUntil: null,
    metadata: null,
  };

  it("snoozes an alert the Alerts tab could snooze", () => {
    expect(pushSnoozePlan(alert, NOW)).toBe("snooze");
    // A snooze that has run out can be snoozed again.
    expect(pushSnoozePlan({ ...alert, snoozedUntil: "2026-12-19T08:00:00Z" }, NOW)).toBe("snooze");
  });

  it("only says so when it is already snoozed", () => {
    expect(pushSnoozePlan({ ...alert, snoozedUntil: "2026-12-19T10:00:00Z" }, NOW)).toBe("already");
  });

  it("opens decisions, task notices and archived alerts instead of snoozing them", () => {
    expect(pushSnoozePlan({ ...alert, requiresAction: true }, NOW)).toBe("open");
    expect(
      pushSnoozePlan(
        {
          ...alert,
          actions: [{ type: "approve", kind: "transfer.approve", entityId: "t", branchId: "b" }],
        },
        NOW,
      ),
    ).toBe("open");
    expect(pushSnoozePlan({ ...alert, metadata: { itemId: "transfer:t" } }, NOW)).toBe("open");
    expect(pushSnoozePlan({ ...alert, archivedAt: "2026-12-19T08:00:00Z" }, NOW)).toBe("open");
  });

  it("goes to Alerts with a short line, on the alert when the snooze failed", () => {
    expect(routeAfterSnooze(ID, true)).toEqual({
      pathname: "/alerts",
      params: { notice: "snoozed" },
    });
    expect(routeAfterSnooze(ID, false)).toEqual({
      pathname: "/alerts",
      params: { open: ID, notice: "snooze-failed" },
    });
    expect(pushNoticeText("snoozed")).toBe("Snoozed for 1 hour. It comes back unread.");
    expect(pushNoticeText("anything")).toBeNull();
    expect(pushNoticeText(undefined)).toBeNull();
  });
});
