const test = require('node:test');
const assert = require('node:assert/strict');
const { isOlderVersion, isPlainVersion } = require('../dist/mobile-release.js');

test('a phone below the minimum version is older (M2 Phase 4)', () => {
  assert.equal(isOlderVersion('1.0.0', '1.0.1'), true);
  assert.equal(isOlderVersion('1.9.9', '1.10.0'), true);
  assert.equal(isOlderVersion('0.9.12', '1.0.0'), true);
});

test('the minimum itself and anything newer keep working', () => {
  assert.equal(isOlderVersion('1.0.1', '1.0.1'), false);
  assert.equal(isOlderVersion('1.10.0', '1.9.9'), false);
  assert.equal(isOlderVersion('2.0.0', '1.99.99'), false);
});

test('an unreadable version or no minimum never locks anyone out', () => {
  assert.equal(isOlderVersion('1.0.0', null), false);
  assert.equal(isOlderVersion(null, '1.0.0'), false);
  assert.equal(isOlderVersion(undefined, '1.0.0'), false);
  assert.equal(isOlderVersion('1.0', '1.0.1'), false);
  assert.equal(isOlderVersion('1.0.0', 'latest'), false);
});

test('only plain three-part versions are versions', () => {
  assert.equal(isPlainVersion('1.4.2'), true);
  assert.equal(isPlainVersion('1.4'), false);
  assert.equal(isPlainVersion('1.4.2-beta'), false);
});
