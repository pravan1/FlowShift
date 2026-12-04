'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { suggestRecurring } = require('../lib/recurrence-detection');
test('suggests only repeated posted USD transactions and leaves them unconfirmed', () => {
  const transaction = (id, date) => ({ id, datePosted: date, displayName: 'Rent', amount: '-100.00', currency: 'USD', pendingStatus: 'NoReconciliation' });
  const items = [transaction('a', '2026-09-01'), transaction('b', '2026-10-01'), transaction('c', '2026-11-01')];
  const suggestions = suggestRecurring([...items, items[0]], '2026-11-10');
  assert.equal(suggestions.length, 1); assert.equal(suggestions[0].cadence, 'monthly'); assert.equal(suggestions[0].confirmed, false); assert.equal(suggestions[0].nextDate, '2026-12-01');
  assert.equal(suggestRecurring(items.map(t => ({ ...t, pendingStatus: 'InstitutionPending' })), '2026-11-10').length, 0);
  assert.equal(suggestRecurring(items.slice(0, 2), '2026-11-10').length, 0);
});
