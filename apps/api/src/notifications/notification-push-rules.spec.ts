import { NotificationCategory } from "@prisma/client";
import {
  branchChosen,
  chosenBranchIds,
  inQuietHours,
  minutesFromTime,
  minutesInZone,
  pushCategoryFor,
  pushChannelFor,
} from "./notification-push-rules";

describe("push rules (phone app review, Phase 1)", () => {
  it("picks a channel: decisions first, then stock when that's all a push is", () => {
    const item = (requiresAction: boolean, category: NotificationCategory) => ({
      requiresAction,
      category,
    });
    expect(pushChannelFor([item(true, NotificationCategory.inventory)])).toBe("alerts");
    expect(
      pushChannelFor([
        item(false, NotificationCategory.inventory),
        item(false, NotificationCategory.expiry),
      ]),
    ).toBe("stock");
    expect(
      pushChannelFor([
        item(false, NotificationCategory.inventory),
        item(false, NotificationCategory.sales),
      ]),
    ).toBe("general");
  });

  it("reads quiet hours, including hours that cross midnight", () => {
    expect(minutesFromTime("22:30")).toBe(1350);
    expect(minutesFromTime("24:00")).toBeNull();
    expect(minutesFromTime(null)).toBeNull();
    expect(inQuietHours("22:00", "07:00", 23 * 60)).toBe(true);
    expect(inQuietHours("22:00", "07:00", 6 * 60 + 59)).toBe(true);
    expect(inQuietHours("22:00", "07:00", 7 * 60)).toBe(false);
    expect(inQuietHours("13:00", "14:00", 13 * 60 + 30)).toBe(true);
    expect(inQuietHours("13:00", "14:00", 12 * 60)).toBe(false);
    expect(inQuietHours("13:00", "13:00", 13 * 60)).toBe(false);
    expect(inQuietHours(null, "07:00", 0)).toBe(false);
  });

  it("tells the time in the pharmacy's time zone", () => {
    // 18:45 UTC is 00:15 the next day in Colombo.
    expect(minutesInZone("Asia/Colombo", new Date("2026-12-18T18:45:00Z"))).toBe(15);
    expect(minutesInZone("UTC", new Date("2026-12-18T18:45:00Z"))).toBe(18 * 60 + 45);
  });

  it("pushes every branch unless the person chose some", () => {
    expect(chosenBranchIds(null)).toBeNull();
    expect(chosenBranchIds("b1")).toBeNull();
    const chosen = chosenBranchIds(["b1", 3]);
    expect(branchChosen(chosen, "b1")).toBe(true);
    expect(branchChosen(chosen, "b2")).toBe(false);
    expect(branchChosen(chosen, null)).toBe(true);
    expect(branchChosen(null, "b2")).toBe(true);
  });
});

describe("pushCategoryFor (phone phase 2: Snooze 1 h on the push)", () => {
  const alert = { requiresAction: false, dedupeKey: "event:transfer:1" };
  it("offers the snooze buttons only on one alert that isn't a decision or a task notice", () => {
    expect(pushCategoryFor([alert])).toBe("alert-snooze");
    expect(pushCategoryFor([{ ...alert, requiresAction: true }])).toBeUndefined();
    expect(
      pushCategoryFor([{ ...alert, dedupeKey: "operational:b:work:transfer:1:transfer.receive" }]),
    ).toBeUndefined();
    expect(pushCategoryFor([{ ...alert, dedupeKey: "event:work-assigned:todo:1:x" }])).toBeUndefined();
    expect(pushCategoryFor([alert, alert])).toBeUndefined();
    expect(pushCategoryFor([])).toBeUndefined();
  });
});
