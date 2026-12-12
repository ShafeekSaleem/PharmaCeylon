import { expect, it } from "@jest/globals";
import type { CounterNotificationsView } from "../../shared/ipc-contract";
import { ageText, bannerNotice, drawerSubtitle } from "./notifications-model";

const view = (over: Partial<CounterNotificationsView> = {}): CounterNotificationsView => ({
  items: [
    {
      id: "a", category: "system", severity: "warning", title: "Low stock", message: null,
      requiresAction: false, readAt: null, createdAt: "2026-12-11T10:00:00.000Z", target: "stock",
    },
    {
      id: "b", category: "system", severity: "critical", title: "Counter 2 not heard from", message: null,
      requiresAction: true, readAt: null, createdAt: "2026-12-11T10:00:00.000Z", target: "counter",
    },
  ],
  unread: 2,
  bannerEnabled: true,
  asOf: "2026-12-11T10:05:00.000Z",
  offline: false,
  pending: 0,
  ...over,
});

it("shows the critical banner only between sales, when wanted, for an unread notice not waved away", () => {
  const none = new Set<string>();
  expect(bannerNotice(view(), { saleOpen: false, hidden: none })?.id).toBe("b");
  expect(bannerNotice(view(), { saleOpen: true, hidden: none })).toBeNull();
  expect(bannerNotice(view({ bannerEnabled: false }), { saleOpen: false, hidden: none })).toBeNull();
  expect(bannerNotice(view(), { saleOpen: false, hidden: new Set(["b"]) })).toBeNull();
  const read = view();
  read.items[1]!.readAt = "2026-12-11T10:06:00.000Z";
  expect(bannerNotice(read, { saleOpen: false, hidden: none })).toBeNull();
  expect(bannerNotice(null, { saleOpen: false, hidden: none })).toBeNull();
});

it("words ages and the drawer's header", () => {
  const now = new Date("2026-12-11T12:00:00.000Z");
  expect(ageText("2026-12-11T11:59:40.000Z", now)).toBe("Just now");
  expect(ageText("2026-12-11T11:48:00.000Z", now)).toBe("12 min ago");
  expect(ageText("2026-12-11T09:00:00.000Z", now)).toBe("3 h ago");
  expect(ageText("2026-12-09T09:00:00.000Z", now)).toBe("2 d ago");
  expect(drawerSubtitle(view())).toBe("For this counter and for you · 2 unread");
  expect(drawerSubtitle(view({ unread: 0 }))).toBe("For this counter and for you · all read");
});
