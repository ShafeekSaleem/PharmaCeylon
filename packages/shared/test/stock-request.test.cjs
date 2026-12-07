const test = require('node:test');
const assert = require('node:assert/strict');
const s = require('../dist/stock-request.js');

const base = {
  fromBranch: { id: 'b1', name: 'Colombo' },
  toBranch: { id: 'b2', name: 'Kandy' },
  transfer: null,
};

test('status reads from the side of the branch looking at it', () => {
  assert.equal(s.stockRequestStatusLabel({ ...base, status: 'open' }, 'in'), 'Waiting for Colombo');
  assert.equal(s.stockRequestStatusLabel({ ...base, status: 'open' }, 'out'), 'Waiting for you');
  assert.equal(s.stockRequestStatusLabel({ ...base, status: 'declined' }, 'in'), 'Colombo declined');
  assert.equal(s.stockRequestStatusLabel({ ...base, status: 'cancelled' }, 'out'), 'Kandy cancelled');
  assert.equal(
    s.stockRequestStatusLabel(
      { ...base, status: 'sent', transfer: { id: 't1', transferNumber: 'TR-0042', status: 'requested' } },
      'in',
    ),
    'Sent as TR-0042',
  );
});

test('request transfer is offered for a short row another branch can help with', () => {
  assert.equal(s.shouldOfferStockRequest({ stockStatus: 'out', otherBranchesAvailable: [40], canRequest: true }), true);
  assert.equal(s.shouldOfferStockRequest({ stockStatus: 'low', otherBranchesAvailable: [0, 3], canRequest: true }), true);
  assert.equal(s.shouldOfferStockRequest({ stockStatus: 'ok', otherBranchesAvailable: [40], canRequest: true }), false);
  assert.equal(s.shouldOfferStockRequest({ stockStatus: 'out', otherBranchesAvailable: [], canRequest: true }), false);
  assert.equal(s.shouldOfferStockRequest({ stockStatus: 'out', otherBranchesAvailable: [40], canRequest: false }), false);
});
