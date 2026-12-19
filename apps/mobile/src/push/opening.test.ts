import { createPendingOpen, routeForAlert } from "./opening";

const ID = "0b9f3c1e-2a4d-4c5e-9f00-123456789abc";

describe("opening a push (M2 #398 Phase 3 part 2)", () => {
  it("keeps a tap until the tabs take it, once", () => {
    const pending = createPendingOpen();
    const listener = jest.fn();
    pending.subscribe(listener);
    pending.tapped({ key: "push-1", isDefaultAction: true, data: { notificationId: ID } });
    expect(pending.peek()).toBe(ID);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(pending.take()).toBe(ID);
    expect(pending.take()).toBeNull();
    // The launching push is reported again by the listener: it isn't opened twice.
    pending.tapped({ key: "push-1", isDefaultAction: true, data: { notificationId: ID } });
    expect(pending.peek()).toBeNull();
  });

  it("ignores other buttons and pushes that aren't about an alert", () => {
    const pending = createPendingOpen();
    pending.tapped({ key: "a", isDefaultAction: false, data: { notificationId: ID } });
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
});
