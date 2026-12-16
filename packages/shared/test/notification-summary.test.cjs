const test = require('node:test');
const assert = require('node:assert/strict');
const {
  notificationHeadline,
  notificationSummary,
  shortenText,
  HEADLINE_MAX,
  SUMMARY_MAX,
} = require('../dist/notification-summary.js');

test('the headline drops the branch the row already shows', () => {
  assert.equal(
    notificationHeadline({ title: 'Till 2 at "Galle Fort" has gone quiet', branch: { name: 'Galle Fort' } }),
    'Till 2 has gone quiet',
  );
  assert.equal(
    notificationHeadline({ title: 'Web POS fallback at "Kandy" ends soon' }),
    'Web POS fallback ends soon',
  );
});

test('the counter wording is shortened and the reference kept', () => {
  assert.equal(
    notificationHeadline({ title: 'Approved — waiting at the counter · TR-0042' }),
    'Waiting at the counter · TR-0042',
  );
});

test('a long title is cut at a word with an ellipsis', () => {
  const title = 'Counter says something does not match on the delivery note for the supplier order';
  const headline = notificationHeadline({ title });
  assert.ok(headline.length <= HEADLINE_MAX);
  assert.ok(headline.endsWith('…'));
  assert.ok(!headline.includes('  '));
});

test('low stock and expiry read their own figures', () => {
  assert.equal(
    notificationSummary({ title: '9 products are low on stock', entityType: 'inventory_alert', metadata: { affectedCount: 9, outCount: 3, sellingOutCount: 2 } }),
    '2 out and still selling',
  );
  assert.equal(
    notificationSummary({ title: 'x', entityType: 'inventory_alert', metadata: { affectedCount: 9, outCount: 3, sellingOutCount: 0 } }),
    '3 out of stock',
  );
  assert.equal(
    notificationSummary({ title: 'x', entityType: 'inventory_alert', metadata: { affectedCount: 4, outCount: 0 } }),
    'Below the reorder level',
  );
  assert.equal(
    notificationSummary({ title: 'x', entityType: 'expiry_alert', metadata: { expiredCount: 1 } }),
    '1 expired batch still on hand',
  );
  assert.equal(
    notificationSummary({ title: 'x', entityType: 'expiry_alert', metadata: { expiredCount: 0 } }),
    'Expiring soon',
  );
});

test('any other notification shows the first sentence of its message, short', () => {
  assert.equal(
    notificationSummary({ title: 'x', message: 'It ends at 18:00. Checkout then returns to PharmaCeylon POS only.' }),
    'It ends at 18:00',
  );
  const long = notificationSummary({ title: 'x', message: 'Review held delivery for the supplier order with damaged cartons and fewer units than the note says' });
  assert.ok(long.length <= SUMMARY_MAX);
  assert.equal(notificationSummary({ title: 'x', message: null }), null);
  assert.equal(notificationSummary({ title: 'x', message: '   ' }), null);
});

test('the counter message leaves out the branch', () => {
  assert.equal(
    notificationSummary({ title: 'x', message: 'Dispatch approved transfer in PharmaCeylon POS at Galle Fort. Galle → Kandy', branch: { name: 'Galle Fort' } }),
    'Dispatch approved transfer',
  );
});

test('shortenText leaves short text alone', () => {
  assert.equal(shortenText('  Short   text ', 20), 'Short text');
});

test("copes with a row that has no title, message or branch name", () => {
  assert.equal(notificationHeadline({}), "");
  assert.equal(notificationSummary({ message: 5, branch: {} }), null);
});
