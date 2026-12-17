const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { isDailyWorkKind, DAILY_WORK_KINDS, SALES_RECOVERY_DAILY_WORK_KINDS, SETUP_DAILY_WORK_KINDS } = require("../dist/dashboard.js");
const { SETUP_TASK_DAILY_WORK_KIND } = require("../dist/setup-readiness.js");

const fixtureDir = path.join(__dirname, "..", "fixtures");
const baseline = JSON.parse(
  fs.readFileSync(path.join(fixtureDir, "daily-work-items-baseline.json"), "utf8"),
);
const recovery = JSON.parse(
  fs.readFileSync(path.join(fixtureDir, "daily-work-items-w11-sales-recovery.json"), "utf8"),
);

const setup = JSON.parse(
  fs.readFileSync(path.join(fixtureDir, "daily-work-items-w8-setup.json"), "utf8"),
);

const LEGACY_KINDS = DAILY_WORK_KINDS.filter(
  (kind) =>
    !SALES_RECOVERY_DAILY_WORK_KINDS.includes(kind) &&
    !SETUP_DAILY_WORK_KINDS.includes(kind),
);

function isLegacyDailyWorkKind(value) {
  return LEGACY_KINDS.includes(value);
}

test("current registry includes sales recovery kinds", () => {
  for (const kind of SALES_RECOVERY_DAILY_WORK_KINDS) {
    assert.equal(isDailyWorkKind(kind), true);
  }
});

test("legacy desktop/mobile builds ignore unknown kinds but keep known rows", () => {
  const merged = [...baseline, ...recovery];
  const legacyVisible = merged.filter((row) => isLegacyDailyWorkKind(row.kind));
  assert.deepEqual(
    legacyVisible.map((row) => row.kind),
    baseline.map((row) => row.kind),
  );
  for (const row of recovery) {
    assert.equal(isLegacyDailyWorkKind(row.kind), false);
    assert.equal(isDailyWorkKind(row.kind), true);
  }
});
test("setup kinds are known to current builds and ignored by older ones", () => {
  assert.ok(setup.length > 0);
  for (const row of setup) {
    assert.equal(row.category, "setup");
    assert.equal(isDailyWorkKind(row.kind), true);
    assert.equal(SETUP_DAILY_WORK_KINDS.includes(row.kind), true);
    assert.equal(isLegacyDailyWorkKind(row.kind), false);
  }
  const merged = [...baseline, ...setup];
  assert.deepEqual(
    merged.filter((row) => isLegacyDailyWorkKind(row.kind)).map((row) => row.kind),
    baseline.map((row) => row.kind),
  );
});

test("each setup kind maps from exactly one required readiness task", () => {
  const mapped = Object.values(SETUP_TASK_DAILY_WORK_KIND);
  assert.deepEqual([...mapped].sort(), [...SETUP_DAILY_WORK_KINDS].sort());
  assert.equal(SETUP_TASK_DAILY_WORK_KIND.prepare_staff, undefined);
  assert.equal(SETUP_TASK_DAILY_WORK_KIND.choose_offline_counter, undefined);
});

const assignment = JSON.parse(
  fs.readFileSync(path.join(fixtureDir, "daily-work-items-w11-assignment.json"), "utf8"),
);

/** Fields every DailyWorkItem carried before W11 assignment (#306); old builds read only these. */
const PRE_ASSIGNMENT_FIELDS = Object.keys(baseline[0]);

test("assignment rows keep every field older builds read, unchanged in type", () => {
  for (const row of assignment.items) {
    assert.equal(isDailyWorkKind(row.kind), true);
    for (const field of PRE_ASSIGNMENT_FIELDS) {
      assert.ok(field in row, `missing ${field}`);
    }
    assert.equal(typeof row.priority, "number");
  }
});

test("assignment fields are additive and internally consistent", () => {
  const added = [
    "team",
    "priorityAuto",
    "priorityOverride",
    "requester",
    "assignee",
    "assignedBy",
    "assignedAt",
    "assignmentVersion",
    "canAssign",
  ];
  for (const row of assignment.items) {
    for (const field of added) assert.ok(field in row, `missing ${field}`);
    // Effective priority is the override when set, else the automatic one.
    assert.equal(row.priority, row.priorityOverride ? row.priorityOverride.level : row.priorityAuto);
    if (row.priorityOverride) assert.ok(row.priorityOverride.reason.length > 0);
    // An unassigned row has no assigner, no timestamp, and a team row is never "mine".
    if (!row.assignee) {
      assert.equal(row.assignedBy, null);
      assert.equal(row.assignedAt, null);
    }
    if (row.team) assert.equal(row.mine, false);
  }
});

test("candidate and conflict bodies keep their wire shape", () => {
  const reasons = [
    "requester_cannot_approve",
    "missing_permission",
    "account_disabled",
    "no_branch_role",
  ];
  for (const c of assignment.assigneeCandidates) {
    assert.deepEqual(Object.keys(c).sort(), ["eligible", "id", "name", "reason", "role"]);
    assert.equal(c.eligible, c.reason === null);
    if (c.reason !== null) assert.ok(reasons.includes(c.reason));
  }
  assert.equal(assignment.conflict.code, "assignment_conflict");
  assert.deepEqual(Object.keys(assignment.conflict).sort(), [
    "assignee",
    "assignmentVersion",
    "code",
    "priority",
    "priorityOverride",
  ]);
});

const w11 = JSON.parse(
  fs.readFileSync(path.join(fixtureDir, "daily-work-w11-escalate-snooze-overview.json"), "utf8"),
);
const {
  DAILY_WORK_STEP_PERMISSIONS,
  DAILY_WORK_TASK_STAGES,
  DAILY_WORK_URGENCIES,
  WORK_CATEGORIES_FOR_FILTER,
  canSnoozeDailyWorkItem,
  dailyWorkTaskStage,
  dailyWorkUrgency,
} = require("../dist/dashboard.js");
const {
  DAILY_WORK_SURFACE_COVERAGE,
  MOBILE_NATIVE_DECISION_KINDS,
  MOBILE_NATIVE_START_KINDS,
  MOBILE_NATIVE_DONE_KINDS,
} = require("../dist/daily-work-coverage.js");
const { COUNTER_WORK_DAILY_KIND } = require("../dist/counter-work.js");

const ASSIGNMENT_FIELDS = Object.keys(assignment.items[0]);

test("snooze and escalate rows keep every field assignment-era builds read", () => {
  for (const row of [w11.snoozedItem, w11.escalatedItem, ...w11.overview.items]) {
    for (const field of ASSIGNMENT_FIELDS) assert.ok(field in row, `missing ${field}`);
    assert.equal(isDailyWorkKind(row.kind), true);
  }
  assert.equal(typeof w11.snoozedItem.snoozedUntil, "string");
  assert.equal(w11.escalatedItem.priorityOverride.level, 0);
  assert.equal(w11.escalatedItem.priority, 0);
  assert.ok(w11.escalatedItem.priorityOverride.reason.length > 0);
});

test("refusal bodies and the desktop web-task count keep their wire shape", () => {
  assert.deepEqual(Object.keys(w11.snoozeRefusal).sort(), ["code", "reason"]);
  assert.ok(["blocked", "overdue", "recovery"].includes(w11.snoozeRefusal.reason));
  assert.equal(w11.escalateConflict.code, "already_escalated");
  assert.deepEqual(Object.keys(w11.webTaskCount).sort(), ["asOf", "count"]);
  assert.equal(w11.webTaskCountCapped.truncated, true);
});

test("overview response is additive and its rows carry their branch", () => {
  const o = w11.overview;
  assert.equal(o.scope, "branches");
  for (const row of o.items) assert.ok(row.branchId && row.branchName);
  for (const b of o.branches) {
    assert.ok(["ok", "error"].includes(b.status));
    assert.equal(typeof b.truncated, "boolean");
    if (b.status === "error") assert.equal(b.counts.all, 0);
  }
  assert.equal(typeof o.truncated, "boolean");
  for (const n of o.notIncluded) assert.deepEqual(Object.keys(n).sort(), ["branchId", "branchName", "reason", "role"]);
  const q = new URLSearchParams(w11.overviewQuery);
  for (const m of q.get("modules").split(",")) assert.ok(WORK_CATEGORIES_FOR_FILTER.includes(m));
  for (const s of q.get("stages").split(",")) assert.ok(DAILY_WORK_TASK_STAGES.includes(s));
  for (const u of q.get("urgencies").split(",")) assert.ok(DAILY_WORK_URGENCIES.includes(u));
});

test("stage, urgency and snooze rules give the fixture rows the expected answers", () => {
  assert.equal(dailyWorkTaskStage(w11.escalatedItem), "pending_decision");
  assert.equal(dailyWorkUrgency(w11.escalatedItem, "2026-12-07T09:00:00.000Z", "Asia/Colombo"), "urgent");
  assert.equal(canSnoozeDailyWorkItem(w11.snoozedItem), true);
  assert.equal(canSnoozeDailyWorkItem({ ...w11.snoozedItem, overdue: true }), false);
  assert.equal(canSnoozeDailyWorkItem({ ...w11.snoozedItem, kind: "sale_incident.review" }), false);
});

test("every kind has a step permission and a surface coverage row", () => {
  for (const kind of DAILY_WORK_KINDS) {
    assert.equal(typeof DAILY_WORK_STEP_PERMISSIONS[kind], "string", kind);
    const c = DAILY_WORK_SURFACE_COVERAGE[kind];
    assert.ok(c, kind);
    assert.equal(c.web, "available");
    // Native mobile (M2 #398, owners and managers) flips per kind as its screens land:
    // Phase 3 decides refunds, purchase orders, transfers and write-offs on the phone; Work
    // phase 3b starts orders, transfers and expiry plans from suggestion rows; phase 4 marks
    // to-dos and routines done.
    const native =
      MOBILE_NATIVE_DECISION_KINDS.includes(kind) ||
      MOBILE_NATIVE_START_KINDS.includes(kind) ||
      MOBILE_NATIVE_DONE_KINDS.includes(kind)
        ? "available"
        : "planned";
    assert.equal(c.mobileNative, native, `${kind}: native mobile is ${native} under M2 #398`);
  }
});

test("the desktop runs exactly the counter-work kinds and counts the rest", () => {
  const counter = new Set(Object.values(COUNTER_WORK_DAILY_KIND));
  for (const kind of DAILY_WORK_KINDS) {
    assert.equal(
      DAILY_WORK_SURFACE_COVERAGE[kind].desktop,
      counter.has(kind) ? "available" : "count_only",
      kind,
    );
  }
});

test("phase 3b: suggestions can be put away for a week, other tasks for 3 days", () => {
  const {
    dailyWorkSnoozeMaxMs,
    isSuggestionKind,
    DAILY_WORK_DISMISS_MS,
    DAILY_WORK_SNOOZE_MAX_MS,
  } = require("../dist/dashboard.js");
  assert.equal(DAILY_WORK_DISMISS_MS, 7 * 24 * 60 * 60 * 1000);
  assert.equal(dailyWorkSnoozeMaxMs("reorder.suggest"), DAILY_WORK_DISMISS_MS);
  assert.equal(dailyWorkSnoozeMaxMs("batch.expiry_plan"), DAILY_WORK_DISMISS_MS);
  assert.equal(dailyWorkSnoozeMaxMs("stock_request.respond"), DAILY_WORK_SNOOZE_MAX_MS);
  assert.equal(isSuggestionKind("purchase_order.approve"), false);
});
