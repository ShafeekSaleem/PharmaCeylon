const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const {
  SETUP_READINESS_DESKTOP_TASKS,
} = require(path.join(__dirname, "../dist/setup-readiness.js"));

test("desktop setup tasks pin stable keys for W8 onboarding", () => {
  assert.equal(
    SETUP_READINESS_DESKTOP_TASKS.enroll_counter.href,
    "/settings/counters",
  );
  assert.equal(
    SETUP_READINESS_DESKTOP_TASKS.prepare_staff.href,
    "/get-started/team",
  );
  assert.equal(SETUP_READINESS_DESKTOP_TASKS.prepare_staff.optional, true);
  assert.equal(
    SETUP_READINESS_DESKTOP_TASKS.choose_offline_counter.optional,
    true,
  );
});