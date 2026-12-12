const test = require("node:test");
const assert = require("node:assert/strict");
const {
  ApiError,
  COUNTER_BOUNDARY_MESSAGES,
  counterBoundaryMessage,
  parseApiError,
  parseApiErrorBody,
} = require("../dist/api-error.js");
const { createIdempotencyKey, randomUuid, uuidFromBytes } = require("../dist/idempotency.js");
const {
  hasPermission,
  NO_PERMISSION_GRANT,
  permissionGrantFromResponse,
} = require("../dist/permissions.js");
const shared = require("../dist/index.js");

// M2 #398 Phase 0: the web, desktop and mobile clients share one API error, idempotency and
// permission contract. The web's own specs still cover the copy table in detail.

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test("the client helpers are exported from the package root", () => {
  for (const name of [
    "ApiError",
    "parseApiError",
    "parseApiErrorBody",
    "counterBoundaryMessage",
    "createIdempotencyKey",
    "randomUuid",
    "hasPermission",
    "permissionGrantFromResponse",
  ]) {
    assert.equal(typeof shared[name], "function", name);
  }
});

test("a counter-boundary refusal reads as its copy, other bodies as their message", () => {
  const body = JSON.stringify({
    code: "TERMINAL_REQUIRED",
    message: "Terminal authorization failed",
  });
  assert.equal(parseApiError(body, "x"), COUNTER_BOUNDARY_MESSAGES.TERMINAL_REQUIRED);
  assert.equal(counterBoundaryMessage("COST_CONFLICT"), null);
  assert.equal(
    parseApiError(JSON.stringify({ message: ["name is required", "qty must be positive"] }), "x"),
    "Name is required. Qty must be positive.",
  );
  assert.equal(
    parseApiError(JSON.stringify({ message: "invalid credentials" }), "x"),
    "Invalid credentials",
  );
  assert.equal(parseApiError("Bad gateway", "x"), "Bad gateway");
  assert.equal(parseApiError("", "Request failed"), "Request failed");
});

test("ApiError keeps the status, the code and named details", () => {
  const text = JSON.stringify({
    code: "COST_CONFLICT",
    batches: [{ id: "b1" }],
  });
  const error = new ApiError("Batch already in stock", 409, parseApiErrorBody(text));
  assert.ok(error instanceof Error);
  assert.equal(error.name, "ApiError");
  assert.equal(error.status, 409);
  assert.equal(error.code, "COST_CONFLICT");
  assert.deepEqual(error.detail("batches"), [{ id: "b1" }]);
  assert.deepEqual(error.detail("missing"), []);
  assert.equal(new ApiError("x", 500, parseApiErrorBody("not json")).code, null);
});

test("UUIDs are v4 from any source, and keys take a caller's generator", () => {
  assert.match(uuidFromBytes(new Uint8Array(16).fill(255)), V4);
  assert.match(uuidFromBytes(new Uint8Array(16)), V4);
  assert.throws(() => uuidFromBytes(new Uint8Array(8)), RangeError);
  assert.match(randomUuid(), V4);
  assert.equal(
    createIdempotencyKey("refund_approve", "r1", () => "00000000-0000-4000-8000-000000000000"),
    "refund_approve-r1-00000000-0000-4000-8000-000000000000",
  );
  assert.match(createIdempotencyKey("scope", "resource"), /^scope-resource-[0-9a-f-]{36}$/);
});

test("permissions treat anything missing as not granted", () => {
  assert.deepEqual(permissionGrantFromResponse({ permissionKeys: ["refunds.approve"] }), {
    keys: ["refunds.approve"],
    canSelfApprove: false,
    backOfficeAccess: false,
    accessResolved: true,
  });
  assert.equal(
    permissionGrantFromResponse({
      permissionKeys: [],
      canSelfApprove: true,
      backOfficeAccess: true,
    }).canSelfApprove,
    true,
  );
  assert.equal(NO_PERMISSION_GRANT.accessResolved, false);
  assert.equal(hasPermission([], undefined), true);
  assert.equal(hasPermission([], []), true);
  assert.equal(hasPermission(["a"], ["b", "a"]), true);
  assert.equal(hasPermission(["a"], ["b"]), false);
});

test("all branches at once is for an owner, or a manager of two or more branches (M2 #398)", () => {
  const { canSeeAllBranches } = shared;
  const at = (role, ...ids) => ids.map((branchId) => ({ branchId, role }));
  assert.equal(canSeeAllBranches(undefined), false);
  assert.equal(canSeeAllBranches([]), false);
  assert.equal(canSeeAllBranches(at("owner", "b1", "b2")), true);
  assert.equal(canSeeAllBranches(at("owner", "b1")), false);
  assert.equal(canSeeAllBranches(at("manager", "b1", "b2")), true);
  assert.equal(canSeeAllBranches(at("manager", "b1")), false);
  assert.equal(canSeeAllBranches([...at("manager", "b1"), ...at("pharmacist", "b2")]), false);
  assert.equal(canSeeAllBranches(at("pharmacist", "b1", "b2")), false);
});
