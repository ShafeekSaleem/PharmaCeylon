import test from "node:test";
import assert from "node:assert/strict";
import { allowLocalHttp } from "./allow-local-http.mjs";

test("turns plain http on when the manifest says false or uses a placeholder", () => {
  assert.equal(
    allowLocalHttp('<manifest><application android:name=".App" android:usesCleartextTraffic="false"/></manifest>'),
    '<manifest><application android:name=".App" android:usesCleartextTraffic="true"/></manifest>',
  );
  assert.match(
    allowLocalHttp('<application android:usesCleartextTraffic="${usesCleartextTraffic}">'),
    /usesCleartextTraffic="true"/,
  );
});

test("adds it when the manifest doesn't mention it", () => {
  assert.equal(
    allowLocalHttp('<manifest>\n  <application android:name=".App">\n</manifest>'),
    '<manifest>\n  <application android:usesCleartextTraffic="true" android:name=".App">\n</manifest>',
  );
});

test("refuses a file with no application element", () => {
  assert.throws(() => allowLocalHttp("<manifest/>"), /No <application>/);
});
