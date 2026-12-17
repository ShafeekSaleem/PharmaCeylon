const test = require('node:test');
const assert = require('node:assert/strict');
const w = require('../dist/work-create.js');

test('a purchase order needs a purpose, and Other needs a note', () => {
  assert.equal(w.poPurposeProblem(null, ''), 'Pick what the order is for.');
  assert.equal(w.poPurposeProblem('other', '  '), 'Say what the order is for.');
  assert.equal(w.poPurposeProblem('other', 'Clinic order'), null);
  assert.equal(w.poPurposeProblem('restock_low_stock', ''), null);
  assert.equal(w.poPurposeProblem('new_product', 'x'.repeat(201)), 'Keep the note to 200 characters.');
  assert.equal(w.isPoPurpose('seasonal_demand'), true);
  assert.equal(w.isPoPurpose('whatever'), false);
});

test('the purpose reads as a short fact on the row', () => {
  assert.equal(w.poPurposeFact('restock_low_stock', null), 'For restock low stock');
  assert.equal(w.poPurposeFact('replace_expired_damaged', null), 'For replace expired or damaged stock');
  assert.equal(w.poPurposeFact('other', 'Clinic order'), 'For: Clinic order');
  assert.equal(w.poPurposeFact('other', ''), null);
  assert.equal(w.poPurposeFact(null, null), null);
});

test('a form fills up to five lines, lowest stock first, skipping what is on it', () => {
  const c = (id, available) => ({ productId: id, name: id, available, reorderLevel: 10, qty: 5 });
  const all = [c('a', 8), c('b', 0), c('c', 3), c('d', 1), c('e', 9), c('f', 2), c('g', 4)];
  assert.deepEqual(w.fillLines(all).map((x) => x.productId), ['b', 'd', 'f', 'c', 'g']);
  assert.deepEqual(w.fillLines(all, new Set(['b', 'd', 'f', 'c', 'g'])).map((x) => x.productId), ['a', 'e']);
  assert.deepEqual(w.fillLines([{ ...c('z', 0), qty: 0 }]), []);
});

test('the stock line says how many are left and the reorder level', () => {
  assert.equal(w.stockLineText(3, 20), '3 left · reorder at 20');
  assert.equal(w.stockLineText(0, 20), 'None left · reorder at 20');
  assert.equal(w.stockLineText(4, 0), '4 left');
});

test('the order total matches the API: discount, then 18% tax; unpriced lines are counted', () => {
  const r = w.poDraftTotal([
    { productId: 'a', qty: 10, unitCost: '100.00' },
    { productId: 'b', qty: 2, unitCost: 50, discountPercent: 10 },
    { productId: 'c', qty: 1, unitCost: null },
  ]);
  assert.equal(r.total, 1180 + 106.2);
  assert.equal(r.unpriced, 1);
});

test('suppliers used most recently come first, three at most, then by name', () => {
  const s = (id, last) => ({ id, name: id, leadTimeDays: 2, lastOrderedAt: last });
  const picks = w.orderSupplierPicks([
    s('Zeta', '2026-12-01T00:00:00Z'),
    s('Alpha', null),
    s('Hemas', '2026-12-16T00:00:00Z'),
    s('Beta', '2026-11-01T00:00:00Z'),
    s('Gamma', '2026-12-10T00:00:00Z'),
  ]);
  assert.deepEqual(picks.map((p) => p.id), ['Hemas', 'Gamma', 'Zeta', 'Alpha', 'Beta']);
});

test('the expected date starts at the supplier lead time', () => {
  const now = Date.parse('2026-12-17T10:00:00+05:30');
  const two = w.expectedOnChoices(2, now, 'Asia/Colombo');
  assert.equal(two.pick, '2026-12-19');
  assert.equal(two.choices[0].date, '2026-12-18');
  assert.equal(two.choices[0].label, 'Tomorrow');
  assert.equal(two.choices.length, 7);
  const ten = w.expectedOnChoices(10, now, 'Asia/Colombo');
  assert.equal(ten.pick, '2026-12-27');
  assert.equal(ten.choices.length, 8);
  assert.equal(ten.choices[7].date, '2026-12-27');
  assert.equal(w.expectedOnChoices(0, now, 'Asia/Colombo').pick, '2026-12-18');
});

test('a transfer keeps its reason at the start of the notes', () => {
  assert.equal(w.transferNotes('low_there', ''), 'Reason: Low stock there.');
  assert.equal(w.transferNotes('customer_waiting', 'Mr Perera'), 'Reason: Customer waiting. Mr Perera');
});

test('a branch spares only what it has above its own reorder level', () => {
  assert.equal(w.spareQty(24, 10, 20), 14);
  assert.equal(w.spareQty(24, 10, 5), 5);
  assert.equal(w.spareQty(8, 10, 5), 0);
});

test('transfer lines take the soonest expiry first and skip held or expired batches', () => {
  const batches = [
    { id: 'late', expiryDate: '2027-06-01', availableQty: 50 },
    { id: 'soon', expiryDate: '2027-01-01', availableQty: 5 },
    { id: 'gone', expiryDate: '2026-01-01', availableQty: 9, expired: true },
    { id: 'held', expiryDate: '2026-12-30', availableQty: 9, isQuarantined: true },
  ];
  assert.deepEqual(w.pickBatchesFefo(batches, 8), [
    { batchId: 'soon', qty: 5 },
    { batchId: 'late', qty: 3 },
  ]);
  assert.equal(w.pickBatchesFefo(batches, 60), null);
});

test('a stocktake needs what to count, and a shelf needs a name', () => {
  assert.equal(w.stocktakeProblem(null, '', 0), 'Pick what to count.');
  assert.equal(w.stocktakeProblem('area', ' ', 0), 'Name the shelf area, such as Shelf B.');
  assert.equal(w.stocktakeProblem('products', '', 0), 'Add the products to count.');
  assert.equal(w.stocktakeProblem('full', '', 0), null);
  assert.equal(w.stocktakeTitle('area', 'Shelf B'), 'Shelf B count');
  assert.equal(w.stocktakeTitle('full', ''), 'Whole branch count');
});

test('due date chips start today', () => {
  const now = Date.parse('2026-12-17T23:30:00+05:30');
  const chips = w.dueDateChoices(now, 'Asia/Colombo');
  assert.equal(chips[0].date, '2026-12-17');
  assert.equal(chips[0].label, 'Today');
  assert.equal(chips[1].label, 'Tomorrow');
  assert.equal(chips.length, 7);
});

test('sellingPaceText describes a branch selling pace in plain words', () => {
  assert.equal(w.sellingPaceText(0), 'None sold here in 90 days');
  assert.equal(w.sellingPaceText(90), 'Sells about 7 a week here');
  assert.equal(w.sellingPaceText(6), 'Sells about 2 a month here');
  assert.equal(w.sellingPaceText(1), 'Sells less than 1 a month here');
});
