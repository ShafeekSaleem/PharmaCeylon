import type { DailyWorkAssigneeCandidate, DailyWorkItem } from "@pharmaceylon/shared";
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
  groupBySection,
  ownerText,
  assignedText,
  pickerLine,
  pickerName,
  pickerRows,
  notNowUntil,
  putAwayText,
  rowButton,
  startRoute,
  startSideAction,
  undoAssignment,
  workBadgeCount,
  workCounts,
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

describe("One Work list (17 Dec 2026, phase 1)", () => {
  const now = Date.parse(AS_OF);
  const decision = item({ id: "po:1", approval: true, kind: "purchase_order.approve" });
  const counter = item({
    id: "c:1",
    approval: false,
    where: "counter",
    kind: "held_sale.resume",
    category: "counter",
  } as never);
  const fix = item({
    id: "neg:1",
    approval: false,
    kind: "offline_journal.review",
    category: "counter",
  } as never);
  const mine = item({
    id: "rcv:1",
    approval: false,
    kind: "purchase_order.receive",
    mine: true,
    overdue: true,
    dueAt: "2026-12-11T06:00:00.000Z",
  } as never);

  it("puts decisions first, then fixes, my work and counter steps", () => {
    const groups = groupBySection([counter, mine, fix, decision], { now, timeZone: ZONE });
    expect(groups.map((group) => group.title)).toEqual([
      "Needs your decision",
      "Fix first",
      "Your work",
      "At the counter",
    ]);
    expect(groups[2]!.rows[0]!.view.why).toBe("24 h late");
  });

  it("gives each row one button: Review, Assign or Open, and none at the counter", () => {
    const [d] = groupBySection([decision], { now }).flatMap((group) => group.rows);
    expect(rowButton(d!.item, d!.view)).toEqual({ label: "Review", go: "decide" });
    expect(
      rowButton(item({ kind: "counter_mismatch.review" }), { primaryAction: "review" }),
    ).toEqual({ label: "Review", go: "details" });
    // Phase 2 item 6: supplier returns and prepared deliveries are decided on the phone.
    for (const kind of ["goods_return.approve", "prepared_receipt.approve"] as const) {
      expect(rowButton(item({ kind }), { primaryAction: "review" })).toEqual({
        label: "Review",
        go: "decide",
      });
    }
    // Cash collected and payment recovery are not decisions: they open on the web.
    for (const kind of ["collected_money.review", "payment_recovery.review"] as const) {
      expect(rowButton(item({ kind }), { primaryAction: "open" })).toEqual({
        label: "Open",
        go: "details",
      });
    }
    expect(rowButton(item({}), { primaryAction: "assign" })).toEqual({
      label: "Assign",
      go: "assign",
    });
    expect(rowButton(item({}), { primaryAction: "open" })).toEqual({
      label: "Open",
      go: "details",
    });
    expect(rowButton(counter, { primaryAction: "none" })).toBeNull();
  });

  it("counts decisions waiting and my late tasks on the tab", () => {
    expect(
      workBadgeCount([decision, mine, fix, item({ approval: true, blocked: true } as never)]),
    ).toBe(2);
  });

  it("sums up the list as now, today and done", () => {
    const rows = groupBySection([mine, fix, decision], { now, timeZone: ZONE }).flatMap(
      (group) => group.rows,
    );
    // The decision has waited weeks, so it is for today too.
    expect(workCounts(rows, 4)).toEqual({ now: 1, today: 2, done: 4 });
  });
});

describe("Assign v2 (17 Dec 2026, phase 2)", () => {
  const person = (over: Partial<DailyWorkAssigneeCandidate>): DailyWorkAssigneeCandidate =>
    ({
      id: "u",
      name: "Someone",
      role: "Pharmacist",
      eligible: true,
      reason: null,
      ...over,
    }) as DailyWorkAssigneeCandidate;

  it("shows the first five who can take it, and the rest behind Show everyone", () => {
    const people = [
      person({ id: "me", name: "Shafeek", self: true }),
      ...["A", "B", "C", "D", "E"].map((name) => person({ id: name, name })),
      person({ id: "x", name: "Xavi", eligible: false, reason: "missing_permission" }),
    ];
    const top = pickerRows(people, { everyone: false });
    expect(top.rows.map((row) => row.id)).toEqual(["me", "A", "B", "C", "D"]);
    expect(top.more).toBe(2);
    expect(pickerRows(people, { everyone: true }).rows).toHaveLength(7);
    expect(pickerRows(people, { everyone: true, search: " xa " }).rows.map((r) => r.id)).toEqual([
      "x",
    ]);
  });

  it("says who is on shift and how much they have open", () => {
    expect(pickerLine(person({ onShift: true, openTasks: 3 }))).toBe(
      "Pharmacist · on shift · 3 open",
    );
    expect(pickerLine(person({ inToday: true, openTasks: 0 }))).toBe(
      "Pharmacist · in today · nothing open",
    );
    expect(pickerLine(person({}))).toBe("Pharmacist");
    expect(pickerLine(person({ eligible: false, reason: "requester_cannot_approve" }))).toBe(
      "Asked for this, so can't approve it",
    );
    expect(pickerName(person({ self: true }))).toBe("Assign to me");
    expect(pickerName(person({ name: "Nimal" }))).toBe("Nimal");
  });

  it("puts back who had it before on Undo, without a due time that has passed", () => {
    const now = Date.parse("2026-12-17T10:00:00.000Z");
    const before = {
      assignee: { id: "u-1", name: "Nimal", role: "Pharmacist" },
      assignmentNote: "Call first",
      assignmentDueAt: "2026-12-17T09:00:00.000Z",
    } as Pick<DailyWorkItem, "assignee" | "assignmentNote" | "assignmentDueAt">;
    expect(undoAssignment(before, now)).toEqual({
      assigneeId: "u-1",
      note: "Call first",
      dueAt: null,
    });
    expect(
      undoAssignment({ assignee: null, assignmentNote: "x", assignmentDueAt: null }, now),
    ).toEqual({ assigneeId: null, note: null, dueAt: null });
    expect(assignedText({ name: "Nimal" })).toBe("Assigned to Nimal");
    expect(assignedText({ name: "Shafeek", self: true })).toBe("Assigned to you");
    expect(assignedText(null)).toBe("No longer assigned to anyone");
  });
});

describe("Daily work suggestions (phone Work phase 3b)", () => {
  it("gives a suggestion and a stock request a start button with the plan's words", () => {
    expect(rowButton(item({ kind: "reorder.suggest" }), { primaryAction: "start" })).toEqual({
      label: "Create order",
      go: "start",
    });
    expect(rowButton(item({ kind: "stock_request.respond" }), { primaryAction: "start" })).toEqual({
      label: "Send",
      go: "start",
    });
    expect(rowButton(item({ kind: "batch.expiry_plan" }), { primaryAction: "start" })).toEqual({
      label: "Review",
      go: "start",
    });
  });

  it("opens each one's form, filled in, at the row's branch", () => {
    expect(startRoute(item({ id: "reorder:sup-1", kind: "reorder.suggest" }), "b1")).toEqual({
      pathname: "/new-work",
      params: { kind: "po", branch: "b1", supplier: "sup-1" },
    });
    expect(
      startRoute(item({ id: "stockrequest:req-9", kind: "stock_request.respond" }), "b1"),
    ).toEqual({ pathname: "/new-work", params: { kind: "send", branch: "b1", request: "req-9" } });
    expect(startRoute(item({ id: "expiryplan:b1", kind: "batch.expiry_plan" }), "b1")).toEqual({
      pathname: "/expiry-plan",
      params: { branch: "b1" },
    });
    expect(startRoute(item({ kind: "purchase_order.approve" }), "b1")).toBeNull();
  });

  it("offers Not now on suggestions and Decline on stock requests", () => {
    expect(startSideAction("reorder.suggest")).toBe("not_now");
    expect(startSideAction("batch.expiry_plan")).toBe("not_now");
    expect(startSideAction("stock_request.respond")).toBe("decline");
    expect(startSideAction("purchase_order.approve")).toBeNull();
  });

  it("puts a suggestion away for just under a week, and says until when", () => {
    const now = Date.parse("2026-12-17T06:00:00.000Z");
    const until = notNowUntil(now);
    expect(until.getTime()).toBe(now + 7 * 24 * 3_600_000 - 60_000);
    expect(putAwayText(until, ZONE)).toBe("Put away until Thu 24 Dec");
  });
});

describe("Daily work to-dos (phone Work phase 4)", () => {
  it("gives a to-do and a routine's run a Mark done button", () => {
    expect(rowButton(item({ kind: "todo.do" }), { primaryAction: "done" })).toEqual({
      label: "Mark done",
      go: "done",
    });
    expect(rowButton(item({ kind: "routine.check" }), { primaryAction: "done" })).toEqual({
      label: "Mark done",
      go: "done",
    });
  });
});
