import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_HOURS, healthUrl, hourIn, inAwakeHours, parseHours, ping } from "./ping.mjs";

test("reads KEEP_AWAKE_URL as given, else the API root's /health", () => {
  assert.equal(healthUrl({ keepAwakeUrl: " https://x.lk/ping ", apiBaseUrl: "https://a.lk/api/v1" }), "https://x.lk/ping");
  assert.equal(healthUrl({ apiBaseUrl: "https://a.lk/api/v1/" }), "https://a.lk/api/v1/health");
  assert.equal(healthUrl({ apiBaseUrl: "  " }), null);
  assert.equal(healthUrl({}), null);
});

test("blank or all means around the clock; a typo is refused", () => {
  assert.equal(parseHours(undefined), null);
  assert.equal(parseHours(""), null);
  assert.equal(parseHours("ALL"), null);
  assert.deepEqual(parseHours("6-23"), { from: 6, to: 23 });
  assert.deepEqual(parseHours(" 22 - 6 "), { from: 22, to: 6 });
  assert.throws(() => parseHours("6 to 23"), /look like/);
  assert.throws(() => parseHours("8-8"), /window/);
  assert.throws(() => parseHours("6-30"), /window/);
});

test("reads the hour on Sri Lanka's clock by default", () => {
  // 00:30 UTC is 6:00 AM in Colombo (UTC+5:30).
  assert.equal(hourIn(new Date("2026-12-18T00:30:00Z")), 6);
  assert.equal(hourIn(new Date("2026-12-18T00:29:00Z")), 5);
  assert.equal(hourIn(new Date("2026-12-18T00:30:00Z"), "UTC"), 0);
});

test("checks inside the window, wrapping past midnight", () => {
  const at = (iso) => new Date(iso);
  const day = { from: 6, to: 23 };
  assert.equal(inAwakeHours(null, at("2026-12-18T20:00:00Z")), true);
  assert.equal(inAwakeHours(day, at("2026-12-18T00:30:00Z")), true); // 6:00 AM
  assert.equal(inAwakeHours(day, at("2026-12-18T17:29:00Z")), true); // 10:59 PM
  assert.equal(inAwakeHours(day, at("2026-12-18T17:30:00Z")), false); // 11:00 PM
  const night = { from: 22, to: 6 };
  assert.equal(inAwakeHours(night, at("2026-12-18T18:00:00Z")), true); // 11:30 PM
  assert.equal(inAwakeHours(night, at("2026-12-18T06:30:00Z")), false); // noon
});

test("by default checks from 2 PM to 2 AM on Sri Lanka's clock", () => {
  const window = parseHours(DEFAULT_HOURS);
  const at = (iso) => new Date(iso);
  assert.equal(inAwakeHours(window, at("2026-12-18T08:29:00Z")), false); // 1:59 PM
  assert.equal(inAwakeHours(window, at("2026-12-18T08:30:00Z")), true); // 2:00 PM
  assert.equal(inAwakeHours(window, at("2026-12-18T20:29:00Z")), true); // 1:59 AM
  assert.equal(inAwakeHours(window, at("2026-12-18T20:30:00Z")), false); // 2:00 AM
  assert.equal(inAwakeHours(window, at("2026-12-18T03:30:00Z")), false); // 9:00 AM
});

test("tries again when the API is still waking up", async () => {
  const answers = [new Error("timeout"), { ok: false, status: 502 }, { ok: true, status: 200 }];
  const calls = [];
  const status = await ping("https://a.lk/api/v1/health", {
    fetchImpl: async (url) => {
      calls.push(url);
      const next = answers.shift();
      if (next instanceof Error) throw next;
      return next;
    },
    sleep: async () => {},
  });
  assert.equal(status, 200);
  assert.equal(calls.length, 3);
});

test("fails after the last try, so the run shows red", async () => {
  await assert.rejects(
    ping("https://a.lk/api/v1/health", {
      fetchImpl: async () => ({ ok: false, status: 503 }),
      attempts: 2,
      sleep: async () => {},
    }),
    /answered 503/,
  );
});
