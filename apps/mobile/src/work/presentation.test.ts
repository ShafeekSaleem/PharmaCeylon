import type { DailyWorkItem } from "@pharmaceylon/shared";
import baseline from "../../../../packages/shared/fixtures/daily-work-items-baseline.json";
import assignment from "../../../../packages/shared/fixtures/daily-work-items-w11-assignment.json";
import overviewFixture from "../../../../packages/shared/fixtures/daily-work-w11-escalate-snooze-overview.json";
import {
  canEscalate,
  categoryIcon,
  cardAction,
  categoryLabel,
  dueLabel,
  groupByCategory,
  historyLine,
  ineligibleReason,
  ownerText,
  workSummary,
} from "./presentation";

const ZONE = "Asia/Colombo";
const AS_OF = "2026-12-12T06:00:00.000Z"; // 11:30 in Colombo

const item = (over: Partial<DailyWorkItem>): DailyWorkItem =>
  ({ ...(baseline[0] as unknown as DailyWorkItem), ...over }) as DailyWorkItem;

describe("Daily work presentation (M2 #398 Phase 2)", () => {
  it("says how late an overdue task is, in red", () => {
    const late = item({ dueAt: "2026-12-10T06:00:00.000Z", overdue: true });
    expect(dueLabel(late, AS_OF, ZONE)).toEqual({ tone: "danger", text: "2 days late" });
  });

  it("says due today or the day, in the branch's own time zone", () => {
    // 23:00 in Colombo on the 12th is still today there, though it is the 12th 17:30 UTC.
    expect(dueLabel(item({ dueAt: "2026-12-12T17:30:00.000Z" }), AS_OF, ZONE)).toEqual({
      tone: "plain",
      text: "Due today",
    });
    expect(dueLabel(item({ dueAt: "2026-12-14T05:00:00.000Z" }), AS_OF, ZONE)).toEqual({
      tone: "plain",
      text: "Due 14 Dec",
    });
  });

  it("shows how long a task without a deadline has waited, in amber once it is long", () => {
    expect(
      dueLabel(item({ dueAt: null, createdAt: "2026-12-11T20:00:00.000Z" }), AS_OF, ZONE),
    ).toEqual({ tone: "warn", text: "Waiting 10 h" });
    expect(
      dueLabel(item({ dueAt: null, createdAt: "2026-12-12T05:15:00.000Z" }), AS_OF, ZONE),
    ).toEqual({ tone: "plain", text: "Waiting 45 min" });
  });

  it("groups tasks by category in the API's order, with the web's names", () => {
    const items = [
      item({ id: "1", category: "inventory" }),
      item({ id: "2", category: "purchasing" }),
      item({ id: "3", category: "inventory" }),
    ];
    expect(groupByCategory(items).map((s) => [s.title, s.items.map((i) => i.id)])).toEqual([
      ["Stock safety", ["1", "3"]],
      ["Purchasing", ["2"]],
    ]);
    expect(categoryLabel("returns")).toBe("Supplier returns");
  });

  it("offers Assign to owners and managers, Escalate to others, and nothing for counter steps", () => {
    const [assignable, notAssignable] = assignment.items as unknown as DailyWorkItem[];
    expect(cardAction(assignable!)).toBe("assign");
    expect(cardAction(notAssignable!)).toBe("escalate");
    expect(cardAction(item({ where: "counter", canAssign: true }))).toBe("counter");
  });

  it("doesn't offer Escalate on a task that is already urgent", () => {
    const escalated = overviewFixture.escalatedItem as unknown as DailyWorkItem;
    expect(canEscalate(escalated)).toBe(false);
    expect(cardAction({ ...escalated, canAssign: false })).toBeNull();
  });

  it("writes history and assignee reasons in plain words", () => {
    expect(
      historyLine({
        eventName: "daily_work.escalated",
        actorName: "Asha Perera",
        at: AS_OF,
        payload: { reason: "Supplier closes at noon" },
      }),
    ).toBe("Escalated by Asha Perera: Supplier closes at noon");
    expect(
      historyLine({ eventName: "daily_work.assigned", actorName: null, at: AS_OF, payload: {} }),
    ).toBe("Assigned");
    const [, ravi] = assignment.assigneeCandidates;
    expect(ineligibleReason(ravi!.reason)).toBe("Asked for this, so can't approve it");
    expect(ineligibleReason(null)).toBeNull();
  });
});

describe("Compact task rows (Dec 15)", () => {
  it("says who has the task on the row's last line", () => {
    expect(ownerText(item({ where: "counter" }))).toBe("Done at the counter");
    expect(
      ownerText(item({ where: "web", assignee: { id: "u1", name: "Nimal Perera" } } as never)),
    ).toBe("Nimal Perera");
    expect(ownerText(item({ where: "web", assignee: null, team: true } as never))).toBe(
      "Nobody yet",
    );
  });

  it("gives each category an icon", () => {
    expect(categoryIcon("purchasing")).toBe("truck");
    expect(categoryIcon("counter")).toBe("monitor");
  });

  it("sums up the list for the card at the top", () => {
    expect(workSummary({ counts: { all: 9, overdue: 2, approvals: 3 }, dueToday: 4 })).toEqual({
      open: 9,
      overdue: 2,
      dueToday: 4,
      approvals: 3,
    });
    expect(workSummary({ counts: {} })).toEqual({
      open: 0,
      overdue: 0,
      dueToday: 0,
      approvals: 0,
    });
  });
});
