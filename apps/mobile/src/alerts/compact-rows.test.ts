import type { NotificationItem } from "../api/notifications";
import {
  alertFullText,
  alertHeadline,
  alertIcon,
  alertSummary,
  alertTone,
  dayLabel,
  groupByDay,
} from "./presentation";

const alert = (over: Partial<NotificationItem>): NotificationItem =>
  ({
    id: "n1",
    title: "Approved — waiting at the counter · RF-0042",
    message: "Refund RF-0042 was approved. Finish it at the counter.",
    category: "sales",
    severity: "info",
    createdAt: "2026-12-15T04:00:00.000Z",
    actions: [],
    archivedAt: null,
    snoozedUntil: null,
    branch: { id: "b1", name: "Galle Fort" },
    ...over,
  }) as unknown as NotificationItem;

describe("Compact alert rows (Dec 15)", () => {
  it("uses the server's short headline and summary when it sends them", () => {
    const item = alert({ headline: "Short", summary: "One line" });
    expect(alertHeadline(item)).toBe("Short");
    expect(alertSummary(item)).toBe("Galle Fort · One line");
  });

  it("works the same words out itself for an API that doesn't send them yet", () => {
    const item = alert({});
    expect(alertHeadline(item)).toBe("Waiting at the counter · RF-0042");
    expect(alertSummary(item)).toBe("Galle Fort · Refund RF-0042 was approved");
  });

  it("shows the branch alone when the server says there is no summary", () => {
    expect(alertSummary(alert({ summary: null }))).toBe("Galle Fort");
  });

  it("keeps the full words for an opened alert", () => {
    expect(alertFullText(alert({ message: null }))).toBe(
      "Approved — waiting at the counter · RF-0042",
    );
  });

  it("colours a decision teal and the rest by severity", () => {
    const decide = alert({
      actions: [{ type: "approve", kind: "transfer.approve", entityId: "e1", branchId: "b1" }],
    } as Partial<NotificationItem>);
    expect(alertTone(decide)).toBe("decide");
    expect(alertTone(alert({ severity: "critical" }))).toBe("critical");
    expect(alertTone(alert({ severity: "warning" }))).toBe("warning");
    expect(alertTone(alert({ severity: "info" }))).toBe("info");
    expect(alertIcon(alert({ category: "expiry" }))).toBe("clock");
    expect(alertIcon(alert({ category: "inventory" }))).toBe("package");
    // A decision only shows as one while it can still be made.
    expect(alertTone({ ...decide, archivedAt: "2026-12-15T05:00:00.000Z" })).toBe("info");
  });

  it("names the day above each group", () => {
    const now = new Date(2026, 11, 16, 15, 0).getTime();
    expect(dayLabel(new Date(2026, 11, 16, 8, 0).getTime(), now)).toBe("Today");
    expect(dayLabel(new Date(2026, 11, 15, 23, 0).getTime(), now)).toBe("Yesterday");
    expect(dayLabel(new Date(2026, 11, 14, 9, 0).getTime(), now)).toMatch(/14 Dec/);
  });

  it("groups alerts by day in the order they came", () => {
    const now = new Date(2026, 11, 16, 15, 0).getTime();
    const days = groupByDay(
      [
        alert({ id: "a", createdAt: new Date(2026, 11, 16, 9).toISOString() }),
        alert({ id: "b", createdAt: new Date(2026, 11, 16, 8).toISOString() }),
        alert({ id: "c", createdAt: new Date(2026, 11, 15, 8).toISOString() }),
      ],
      now,
    );
    expect(days.map((day) => [day.label, day.items.map((item) => item.id)])).toEqual([
      ["Today", ["a", "b"]],
      ["Yesterday", ["c"]],
    ]);
  });
});
