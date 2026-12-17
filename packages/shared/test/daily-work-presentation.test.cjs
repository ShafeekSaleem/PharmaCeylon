const test = require("node:test");
const assert = require("node:assert/strict");
const { DAILY_WORK_KINDS } = require("../dist/dashboard.js");
const {
  presentWorkItem,
  topWorkItems,
  workFactsOf,
  workDurationText,
  WORK_SECTION_ORDER,
  workDueChoices,
  wallClockToUtc,
  workStartLabel,
} = require("../dist/daily-work-presentation.js");

const NOW = Date.parse("2026-12-17T08:00:00.000Z"); // 13:30 in Colombo
const HOUR = 60 * 60 * 1000;
const TZ = "Asia/Colombo";

function item(overrides = {}) {
  return {
    id: "po:1",
    kind: "purchase_order.receive",
    where: "web",
    category: "purchasing",
    title: "Receive purchase order",
    detail: "Global Pharma",
    reference: "PO-0042",
    status: "issued",
    href: "/purchasing?po=1",
    action: "Open receiving",
    createdAt: new Date(NOW - 2 * HOUR).toISOString(),
    dueAt: null,
    owner: "Receiving team",
    mine: false,
    team: true,
    approval: false,
    blocked: false,
    overdue: false,
    priorityAuto: 2,
    priorityOverride: null,
    priority: 2,
    requester: null,
    assignee: null,
    assignedBy: null,
    assignedAt: null,
    assignmentVersion: 0,
    canAssign: false,
    ...overrides,
  };
}

const opts = { now: NOW, timeZone: TZ, viewerId: "me" };

test("every kind gets a section and a primary action", () => {
  for (const kind of DAILY_WORK_KINDS) {
    for (const approval of [true, false]) {
      const view = presentWorkItem(item({ kind, approval }), opts);
      assert.ok(WORK_SECTION_ORDER.includes(view.section), kind);
      assert.ok(["review", "assign", "open", "start", "done", "none"].includes(view.primaryAction), kind);
      assert.ok(view.why.length > 0, kind);
    }
  }
});

test("a decision is reviewed and says how long it has waited", () => {
  const view = presentWorkItem(
    item({
      kind: "purchase_order.approve",
      approval: true,
      createdAt: new Date(NOW - 26 * HOUR).toISOString(),
    }),
    opts,
  );
  assert.equal(view.section, "decision");
  assert.equal(view.primaryAction, "review");
  assert.equal(view.why, "Waiting 26 h");
  assert.equal(view.tone, "soon");
  assert.equal(view.bucket, "today");
});

test("a blocked decision has no button and waits", () => {
  const view = presentWorkItem(
    item({ kind: "transfer.approve", approval: true, blocked: true }),
    opts,
  );
  assert.equal(view.primaryAction, "none");
  assert.equal(view.why, "Needs another approver");
  assert.equal(view.bucket, "waiting");
});

test("late work is red and to do now", () => {
  const view = presentWorkItem(
    item({ overdue: true, dueAt: new Date(NOW - 50 * HOUR).toISOString() }),
    opts,
  );
  assert.equal(view.why, "2 days late");
  assert.equal(view.tone, "late");
  assert.equal(view.bucket, "now");
});

test("due later today is amber, a future date names the day", () => {
  const today = presentWorkItem(item({ dueAt: "2026-12-17T18:29:59.999Z" }), opts);
  assert.equal(today.why, "Due today");
  assert.equal(today.bucket, "today");
  const later = presentWorkItem(item({ dueAt: "2026-12-19T10:00:00.000Z" }), opts);
  assert.equal(later.why, "Due Sat 19 Dec");
  assert.equal(later.bucket, "week");
});

test("an unassigned task a manager may hand out offers Assign", () => {
  const view = presentWorkItem(item({ canAssign: true }), opts);
  assert.equal(view.primaryAction, "assign");
  assert.equal(view.why, "Nobody has it yet");
});

test("a task with someone else waits on them", () => {
  const view = presentWorkItem(
    item({ assignee: { id: "u2", name: "Nimal Perera", role: "Pharmacist" } }),
    opts,
  );
  assert.equal(view.primaryAction, "open");
  assert.equal(view.why, "With Nimal");
  assert.equal(view.bucket, "waiting");
});

test("counter steps sit in their own section with no button", () => {
  const view = presentWorkItem(item({ kind: "batch.expiry_review", where: "counter" }), opts);
  assert.equal(view.section, "counter");
  assert.equal(view.primaryAction, "none");
});

test("recovery work is fixed first", () => {
  const view = presentWorkItem(item({ kind: "collected_money.review" }), opts);
  assert.equal(view.section, "fix");
  assert.equal(view.bucket, "now");
});

test("facts prefer the server's, else split detail, and add who asked", () => {
  assert.deepEqual(
    workFactsOf(item({ facts: ["Global Pharma", "14 items", "LKR 186,400.00"] }), "me"),
    ["Global Pharma", "14 items", "LKR 186,400.00"],
  );
  assert.deepEqual(
    workFactsOf(
      item({
        detail: "INV-9 · LKR 1200",
        reference: "RF-3",
        requester: { id: "u2", name: "Nimal Perera" },
      }),
      "me",
    ),
    ["INV-9", "LKR 1200", "RF-3"],
  );
  assert.deepEqual(workFactsOf(item({ requester: { id: "u2", name: "Nimal Perera" } }), "me"), [
    "Global Pharma",
    "PO-0042",
    "Asked by Nimal",
  ]);
  assert.deepEqual(workFactsOf(item({ requester: { id: "me", name: "Me" } }), "me"), [
    "Global Pharma",
    "PO-0042",
  ]);
});

test("Top 3 skips waiting and counter rows and puts late work first", () => {
  const rows = [
    item({ id: "a" }),
    item({ id: "b", kind: "transfer.approve", approval: true, blocked: true }),
    item({ id: "c", kind: "batch.expiry_review", where: "counter" }),
    item({
      id: "d",
      overdue: true,
      dueAt: new Date(NOW - 3 * HOUR).toISOString(),
    }),
    item({
      id: "e",
      kind: "purchase_order.approve",
      approval: true,
      createdAt: new Date(NOW - 6 * HOUR).toISOString(),
    }),
    item({ id: "f" }),
  ];
  assert.deepEqual(
    topWorkItems(rows, opts).map((row) => row.item.id),
    ["d", "e", "a"],
  );
});

test("durations read as people say them", () => {
  assert.equal(workDurationText(20 * 1000), "1 min");
  assert.equal(workDurationText(35 * 60 * 1000), "35 min");
  assert.equal(workDurationText(10 * HOUR), "10 h");
  assert.equal(workDurationText(72 * HOUR), "3 days");
});

test("phase 2: an assignment's due time and note show on the row", () => {
  const due = Date.parse("2026-12-17T11:30:00.000Z"); // 5 PM in Colombo
  const view = presentWorkItem(
    item({
      mine: true,
      assignee: { id: "me", name: "Shafeek Saleem", role: "manager" },
      dueAt: new Date(due).toISOString(),
      assignmentDueAt: new Date(due).toISOString(),
      assignmentNote: "  Check the cold chain box first ",
    }),
    opts,
  );
  assert.equal(view.why, "Due by 5 PM");
  assert.equal(view.bucket, "today");
  assert.equal(view.note, "Check the cold chain box first");
});

test("phase 2: a row with someone else says who has it", () => {
  const view = presentWorkItem(
    item({
      approval: true,
      kind: "purchase_order.approve",
      assignee: { id: "u2", name: "Nimal Perera", role: "Pharmacist" },
      createdAt: new Date(NOW - 2 * HOUR).toISOString(),
    }),
    opts,
  );
  assert.equal(view.why, "Waiting 2 h · with Nimal");
  assert.equal(view.note, null);
});

test("phase 2: due choices fall at 5 PM in the branch's time zone", () => {
  assert.equal(
    new Date(wallClockToUtc(2026, 12, 17, 17, TZ)).toISOString(),
    "2026-12-17T11:30:00.000Z",
  );
  const choices = workDueChoices(NOW, TZ);
  assert.equal(choices.length, 7);
  assert.deepEqual(choices.slice(0, 3).map((c) => c.label), [
    "Today 5 PM",
    "Tomorrow 5 PM",
    "Sat 19 Dec",
  ]);
  assert.equal(choices[1].at, "2026-12-18T11:30:00.000Z");
  // After 5 PM, today is no longer offered.
  const evening = workDueChoices(Date.parse("2026-12-17T12:00:00.000Z"), TZ);
  assert.equal(evening[0].label, "Tomorrow 5 PM");
  assert.equal(evening.length, 6);
});

test("phase 3b: suggestions sit in Suggested, this week, and start their own step", () => {
  const reorder = presentWorkItem(
    item({ id: "reorder:s1", kind: "reorder.suggest", canAssign: true, detail: "9 items low, 3 out" }),
    opts,
  );
  assert.equal(reorder.section, "suggested");
  assert.equal(reorder.bucket, "week");
  assert.equal(reorder.primaryAction, "start");
  assert.equal(reorder.why, "Low stock, nothing on order");
  assert.equal(workStartLabel("reorder.suggest"), "Create order");

  const plan = presentWorkItem(item({ id: "expiryplan:b1", kind: "batch.expiry_plan" }), opts);
  assert.equal(plan.section, "suggested");
  assert.equal(workStartLabel("batch.expiry_plan"), "Review");

  // A branch's stock request is ordinary work, due when they need it, with a Send button.
  const asked = presentWorkItem(
    item({
      id: "stockrequest:r1",
      kind: "stock_request.respond",
      dueAt: new Date(NOW + 2 * HOUR).toISOString(),
    }),
    opts,
  );
  assert.equal(asked.section, "yours");
  assert.equal(asked.primaryAction, "start");
  assert.equal(asked.bucket, "today");
  assert.equal(workStartLabel("stock_request.respond"), "Send");
  assert.equal(workStartLabel("purchase_order.receive"), null);
});

test("phase 3b: a suggestion handed to someone else waits on them", () => {
  const view = presentWorkItem(
    item({ kind: "reorder.suggest", assignee: { id: "u2", name: "Nimal Perera" } }),
    opts,
  );
  assert.equal(view.primaryAction, "open");
  assert.equal(view.bucket, "waiting");
});

test("phase 4: a to-do or a routine's run is your work with a Mark done button", () => {
  for (const kind of ["todo.do", "routine.check"]) {
    const view = presentWorkItem(
      item({ kind, category: "todos", id: "todo:1", canAssign: true, mine: false }),
      opts,
    );
    assert.equal(view.section, "yours", kind);
    assert.equal(view.primaryAction, "done", kind);
  }
  const mine = presentWorkItem(item({ kind: "todo.do", category: "todos", mine: true }), opts);
  assert.equal(mine.primaryAction, "done");
});
