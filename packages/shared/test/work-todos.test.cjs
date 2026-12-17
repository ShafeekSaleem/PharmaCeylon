const test = require("node:test");
const assert = require("node:assert/strict");
const t = require("../dist/work-todos.js");

const ID = "0b9c6c1e-2f43-4b6a-9d8e-1a2b3c4d5e6f";

test("to-do and routine item ids read back, and nothing else does", () => {
  assert.equal(t.workTodoItemId(ID), `todo:${ID}`);
  assert.deepEqual(t.parseWorkTodoItemId(`todo:${ID}`), { type: "todo", todoId: ID });
  assert.deepEqual(t.parseWorkTodoItemId(t.routineRunItemId(ID, "2026-12-22")), {
    type: "routine",
    routineId: ID,
    runDate: "2026-12-22",
  });
  assert.equal(t.parseWorkTodoItemId(`routine:${ID}:2026-02-30`), null);
  assert.equal(t.parseWorkTodoItemId(`routine:${ID}`), null);
  assert.equal(t.parseWorkTodoItemId("po:123"), null);
  assert.equal(t.parseWorkTodoItemId("todo:not-a-uuid"), null);
});

test("a routine has days of the week or a day of the month, never both", () => {
  assert.deepEqual(t.normalizeRoutineSchedule({ weekdays: [4, 1, 1] }), {
    weekdays: [1, 4],
    monthDay: null,
  });
  assert.deepEqual(t.normalizeRoutineSchedule({ monthDay: 1 }), { weekdays: [], monthDay: 1 });
  assert.ok("error" in t.normalizeRoutineSchedule({}));
  assert.ok("error" in t.normalizeRoutineSchedule({ weekdays: [1], monthDay: 3 }));
  assert.ok("error" in t.normalizeRoutineSchedule({ monthDay: 29 }));
  assert.ok("error" in t.normalizeRoutineSchedule({ weekdays: [0] }));
});

test("the schedule reads as words", () => {
  assert.equal(t.routineScheduleText({ weekdays: [1], monthDay: null }), "Every Monday");
  assert.equal(t.routineScheduleText({ weekdays: [1, 4], monthDay: null }), "Every Mon and Thu");
  assert.equal(
    t.routineScheduleText({ weekdays: [1, 3, 5], monthDay: null }),
    "Every Mon, Wed and Fri",
  );
  assert.equal(
    t.routineScheduleText({ weekdays: [1, 2, 3, 4, 5], monthDay: null }),
    "Every weekday",
  );
  assert.equal(
    t.routineScheduleText({ weekdays: [1, 2, 3, 4, 5, 6, 7], monthDay: null }),
    "Every day",
  );
  assert.equal(t.routineScheduleText({ weekdays: [], monthDay: 1 }), "On the 1st of each month");
  assert.equal(t.routineScheduleText({ weekdays: [], monthDay: 22 }), "On the 22nd of each month");
  assert.equal(t.routineScheduleText({ weekdays: [], monthDay: 12 }), "On the 12th of each month");
});

test("the run shown is the latest one due, not before the routine started", () => {
  const monday = { weekdays: [1], monthDay: null };
  // Thu 17 Dec 2026: the latest Monday is the 14th.
  assert.equal(t.isoWeekdayOfDateKey("2026-12-17"), 4);
  assert.equal(t.latestRoutineRun("2026-12-17", monday, "2026-12-01"), "2026-12-14");
  assert.equal(t.latestRoutineRun("2026-12-14", monday, "2026-12-14"), "2026-12-14");
  // Set up on Thursday: nothing is due until Monday.
  assert.equal(t.latestRoutineRun("2026-12-17", monday, "2026-12-17"), null);
  assert.equal(t.nextRoutineRun("2026-12-17", monday), "2026-12-21");
  const first = { weekdays: [], monthDay: 1 };
  assert.equal(t.latestRoutineRun("2026-12-17", first, "2026-01-01"), "2026-12-01");
  assert.equal(t.nextRoutineRun("2026-12-17", first), "2027-01-01");
});
