const test = require('node:test');
const assert = require('node:assert/strict');
const d = require('../dist/purchase-order-delivery.js');

test('no open delivery gives null', () => {
  assert.equal(d.poWaitingDelivery({}), null);
  assert.equal(
    d.poWaitingDelivery({
      preparedReceipts: [{ id: 'p1', status: 'posted', preparedAt: '2026-11-01T00:00:00.000Z' }],
      heldDeliveries: [{ id: 'h1', status: 'rejected', requestedAt: '2026-11-01T00:00:00.000Z' }],
    }),
    null,
  );
});

test('a draft prepared receipt needs approval', () => {
  assert.deepEqual(
    d.poWaitingDelivery({ preparedReceipts: [{ id: 'p1', status: 'draft', preparedAt: new Date('2026-11-02T00:00:00.000Z') }] }),
    { source: 'prepared_receipt', id: 'p1', state: 'needs_approval', since: '2026-11-02T00:00:00.000Z' },
  );
});

test('an approved delivery waiting at the counter wins over one needing approval', () => {
  const got = d.poWaitingDelivery({
    preparedReceipts: [{ id: 'p1', status: 'draft', preparedAt: '2026-11-01T00:00:00.000Z' }],
    heldDeliveries: [{ id: 'h1', status: 'approved', requestedAt: '2026-11-03T00:00:00.000Z' }],
  });
  assert.equal(got.id, 'h1');
  assert.equal(got.state, 'at_counter');
  assert.equal(got.source, 'held_delivery');
});

test('within a state the oldest wins', () => {
  const got = d.poWaitingDelivery({
    heldDeliveries: [
      { id: 'h2', status: 'awaiting_approval', requestedAt: '2026-11-05T00:00:00.000Z' },
      { id: 'h1', status: 'awaiting_approval', requestedAt: '2026-11-04T00:00:00.000Z' },
    ],
  });
  assert.equal(got.id, 'h1');
});
