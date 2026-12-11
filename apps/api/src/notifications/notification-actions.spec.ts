import {
  notificationActions,
  openingTime,
  snoozeUntil,
  workItemId,
} from "./notification-actions";

describe("notification actions (N1 #391)", () => {
  const base = {
    actionLabel: "Review order",
    actionHref: "/purchasing?po=po-1",
    entityId: "po-1",
    branchId: "b-1",
    requiresAction: true,
    resolvedAt: null,
    metadata: { kind: "purchase_order.approve", where: "web", itemId: "po:po-1" },
  };

  it("offers Approve and Reject for D1 decisions, then Open", () => {
    expect(notificationActions(base)).toEqual([
      { type: "approve", kind: "purchase_order.approve", entityId: "po-1", branchId: "b-1" },
      { type: "reject", kind: "purchase_order.approve", entityId: "po-1", branchId: "b-1" },
      { type: "open", label: "Review order", href: "/purchasing?po=po-1" },
    ]);
  });

  it("offers only Open for other kinds, for settled ones and for plain alerts", () => {
    const openOnly = [{ type: "open", label: "Review order", href: "/purchasing?po=po-1" }];
    expect(notificationActions({ ...base, metadata: { kind: "stocktake.approve" } })).toEqual(openOnly);
    expect(notificationActions({ ...base, resolvedAt: new Date() })).toEqual(openOnly);
    expect(notificationActions({ ...base, metadata: null })).toEqual(openOnly);
    expect(notificationActions({ ...base, actionHref: null, metadata: null })).toEqual([]);
  });

  it("reads the Daily work task out of a task notification's key", () => {
    expect(workItemId("operational:b-1:work:po:po-1:purchase_order.approve", "b-1")).toBe("po:po-1");
    expect(workItemId("operational:b-1:inventory:low-stock", "b-1")).toBeNull();
    expect(workItemId("event:stock_request:r-1:requested", "b-1")).toBeNull();
    expect(workItemId("operational:b-1:work:po:po-1:purchase_order.approve", null)).toBeNull();
  });

  describe("snooze presets", () => {
    // 11 Dec 2026, 15:00 in Colombo (UTC+5:30).
    const now = new Date("2026-12-11T09:30:00.000Z");
    const colombo = { timeZone: "Asia/Colombo", hours: null };

    it("ends 1 hour or 3 days from now", () => {
      expect(snoozeUntil("1h", colombo, now).toISOString()).toBe("2026-12-11T10:30:00.000Z");
      expect(snoozeUntil("3d", colombo, now).toISOString()).toBe("2026-12-14T09:30:00.000Z");
    });

    it("ends at tomorrow's opening in the branch's own time, or 8:00 without hours", () => {
      expect(snoozeUntil("tomorrow", colombo, now).toISOString()).toBe("2026-12-12T02:30:00.000Z");
      const hours = {
        weekly: {
          sat: { mode: "hours" as const, ranges: [{ opens: "13:00", closes: "18:00" }, { opens: "09:30", closes: "12:00" }] },
        } as never,
        exceptions: [],
      };
      expect(snoozeUntil("tomorrow", { ...colombo, hours }, now).toISOString()).toBe("2026-12-12T04:00:00.000Z");
    });

    it("uses a date's exception before the weekly hours", () => {
      const hours = {
        weekly: { sat: { mode: "hours" as const, ranges: [{ opens: "09:00", closes: "18:00" }] } } as never,
        exceptions: [
          { date: "2026-12-12", label: "Late start", hours: { mode: "hours" as const, ranges: [{ opens: "11:00", closes: "18:00" }] }, source: "owner" as const, holidayKey: null },
        ],
      };
      expect(openingTime(hours, "2026-12-12")).toBe("11:00");
      expect(openingTime(hours, "2026-12-19")).toBe("09:00");
      expect(openingTime({ weekly: { sun: { mode: "closed" } } as never }, "2026-12-13")).toBeNull();
    });
  });
});
