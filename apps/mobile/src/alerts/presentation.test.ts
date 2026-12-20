import type { NotificationItem, NotificationsResponse } from "../api/notifications";
import { setCurrentLanguage } from "../i18n/words";
import {
  ALERT_CHIPS,
  alertActions,
  alertBody,
  chipCount,
  decisionTargetOf,
  emptyText,
  pushNote,
  withOpened,
} from "./presentation";

describe("Alerts presentation (M2 #398 Phase 2)", () => {
  const data = { unread: 3, snoozed: 1, archived: 7 } as NotificationsResponse;

  it("counts each chip but All, as in the mockup", () => {
    expect(chipCount("all", data)).toBeNull();
    expect(chipCount("unread", data)).toBe(3);
    expect(chipCount("snoozed", data)).toBe(1);
    expect(chipCount("archived", data)).toBe(7);
    expect(chipCount("unread", undefined)).toBeNull();
  });

  it("has the mockup's empty messages", () => {
    expect(emptyText("all")).toBe("No alerts.");
    expect(emptyText("unread")).toBe("You have read everything.");
    expect(emptyText("snoozed")).toBe("Nothing snoozed.");
    expect(emptyText("archived")).toBe("Nothing archived yet.");
  });

  it("puts the branch before the details", () => {
    expect(
      alertBody({ branch: { id: "b", name: "Kandy", code: "K" }, message: " 14 items " }),
    ).toBe("Kandy · 14 items");
    expect(alertBody({ branch: null, message: null })).toBe("");
  });

  it("offers snooze and archive on a live alert, archive on a snoozed one, restore on an archived one", () => {
    expect(alertActions({ archivedAt: null, snoozedUntil: null })).toEqual({
      snooze: true,
      archive: true,
      restore: false,
    });
    expect(alertActions({ archivedAt: null, snoozedUntil: "2026-12-12T10:00:00Z" })).toEqual({
      snooze: false,
      archive: true,
      restore: false,
    });
    expect(alertActions({ archivedAt: "2026-12-12T08:00:00Z", snoozedUntil: null })).toEqual({
      snooze: false,
      archive: false,
      restore: true,
    });
  });

  it("opens the phone's decision screen for the phone's decisions only (Phase 3)", () => {
    const approve = { type: "approve" as const, entityId: "e1", branchId: "b1" };
    expect(decisionTargetOf({ actions: [{ ...approve, kind: "transfer.approve" }] })).toEqual({
      kind: "transfer.approve",
      entityId: "e1",
      branchId: "b1",
    });
    expect(
      decisionTargetOf({ actions: [{ ...approve, kind: "counter_mismatch.review" }] }),
    ).toBeNull();
    expect(decisionTargetOf({ actions: [{ type: "open", label: "Open", href: "/x" }] })).toBeNull();
    expect(decisionTargetOf({})).toBeNull();
  });

  it("opens the decision screen from a task notice with no buttons (Phase 2 item 6)", () => {
    const meta = (kind: string, itemId = "return:r1") => ({ kind, itemId, where: "Galle" });
    expect(
      decisionTargetOf({ actions: [], branchId: "b1", metadata: meta("goods_return.approve") }),
    ).toEqual({ kind: "goods_return.approve", entityId: "r1", branchId: "b1" });
    expect(
      decisionTargetOf({
        actions: [],
        branchId: "b1",
        metadata: meta("prepared_receipt.approve", "prepared:p1"),
      }),
    ).toEqual({ kind: "prepared_receipt.approve", entityId: "p1", branchId: "b1" });
    expect(
      decisionTargetOf({
        actions: [],
        branchId: "b1",
        metadata: { kind: "goods_return.approve", where: "web", lateFor: "return:r2" },
      }),
    ).toEqual({ kind: "goods_return.approve", entityId: "r2", branchId: "b1" });
    // Not a phone decision, no branch, or no task: nothing to open.
    expect(
      decisionTargetOf({ actions: [], branchId: "b1", metadata: meta("collected_money.review") }),
    ).toBeNull();
    expect(
      decisionTargetOf({ actions: [], branchId: null, metadata: meta("goods_return.approve") }),
    ).toBeNull();
    expect(
      decisionTargetOf({ actions: [], branchId: "b1", metadata: { kind: "goods_return.approve" } }),
    ).toBeNull();
  });
});

describe("Alerts and push (M2 #398 Phase 3 part 2)", () => {
  const item = (id: string) => ({ id }) as NotificationItem;

  it("shows an alert opened from a push first, once", () => {
    const list = [item("a"), item("b")];
    expect(withOpened(list, item("c")).map((i) => i.id)).toEqual(["c", "a", "b"]);
    expect(withOpened(list, item("b"))).toBe(list);
    expect(withOpened(list, undefined)).toBe(list);
  });

  it("says why pushes don't reach this phone", () => {
    expect(pushNote({ state: "on", token: "t" }, true)).toBeNull();
    expect(pushNote(null, true)).toBeNull();
    expect(pushNote({ state: "blocked" }, true)).toMatch(/phone's settings/);
    expect(pushNote({ state: "notBuilt" }, true)).toMatch(/can't get push alerts/);
    expect(pushNote({ state: "on", token: "t" }, false)).toMatch(/Off for every phone/);
  });

  it("reads the chips and messages in the language chosen when they are drawn (Phase 4 item 1)", () => {
    expect(ALERT_CHIPS.map((chip) => chip.label)).toEqual(["All", "Unread", "Snoozed", "Archived"]);
    setCurrentLanguage("si");
    try {
      expect(ALERT_CHIPS[1]?.label).toBe("නොකියවූ");
      expect(emptyText("all")).toBe("දැනුම්දීම් නැත.");
    } finally {
      setCurrentLanguage("en");
    }
  });
});
