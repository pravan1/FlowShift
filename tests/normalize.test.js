'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeTransactions } = require('../lib/normalize');
const record = { id: 'x', accountId: 'a', amount: '-10.25', currency: 'USD', pendingStatus: 'InstitutionPending', lastUpdated: '2026-01-01T00:00:00Z' };
test('deduplicates stable provider ID and retains pending-to-posted transition', () => {
  const posted = { ...record, amount: '-10.30', pendingStatus: 'Reconciled', lastUpdated: '2026-01-02T00:00:00Z' };
  const result = normalizeTransactions([record, record, posted], 'a');
  assert.equal(result.events.length, 1); assert.equal(result.events[0].amountCents, -1030); assert.equal(result.events[0].status, 'posted'); assert.equal(result.decisionReady, false);
});
test('does not invent cross-ID lineage or trust unsupported data', () => {
  const result = normalizeTransactions([record, { ...record, id: 'different', pendingStatus: 'Reconciled' }, { ...record, id: 'bad', currency: 'EUR' }], 'a');
  assert.equal(result.events.length, 2); assert.ok(result.issues.includes('pending_lineage_unverified')); assert.ok(result.issues.includes('unsupported_or_missing_currency'));
});
test('rejects conflicting duplicates with no reliable order', () => {
  const result = normalizeTransactions([record, { ...record, amount: '-20.00' }], 'a');
  assert.ok(result.issues.includes('conflicting_duplicate'));
});

test('flags posted-to-pending regressions regardless of response order', () => {
  const posted = { ...record, pendingStatus: 'Reconciled', lastUpdated: '2026-01-01T00:00:00Z' };
  const newerPending = { ...record, lastUpdated: '2026-01-02T00:00:00Z' };
  assert.ok(normalizeTransactions([newerPending, posted], 'a').issues.includes('status_regression'));
  assert.equal(normalizeTransactions([newerPending, posted], 'a').events[0].status, 'posted');
  assert.ok(normalizeTransactions([posted, newerPending], 'a').issues.includes('status_regression'));
});
