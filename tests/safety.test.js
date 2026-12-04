'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { safeToSpend } = require('../lib/safety');
const now = Date.parse('2026-12-04T12:00:00Z');
const complete = { snapshot: { currency: 'USD', accountType: 'Deposit', accountSubType: 'Checking', permissionVerified: true, excludesCredit: true, pendingReconciled: true, availableCents: 10000, asOf: '2026-12-04T11:59:00Z' }, now, reserveCents: 2000, conservativeCheckpoints: Array(14).fill(3000), completeness: { obligationsConfirmed: true, coverageVerified: true, forecastValid: true, fundingCheckpointsVerified: true } };
test('computes conservative headroom only with complete verified inputs', () => {
  assert.equal(safeToSpend(complete).safeToSpendCents, 1000);
  assert.equal(safeToSpend({ ...complete, conservativeCheckpoints: Array(14).fill(1999) }).reserveGapCents, 1);
});
test('missing permissions, reconciliation, history, currency or freshness fails closed', () => {
  assert.equal(safeToSpend({ ...complete, snapshot: { ...complete.snapshot, excludesCredit: false } }).status, 'unavailable');
  assert.equal(safeToSpend({ ...complete, snapshot: { ...complete.snapshot, currency: 'EUR' } }).status, 'unavailable');
  assert.equal(safeToSpend({ ...complete, now: now + 20 * 60000 }).status, 'unavailable');
  assert.equal(safeToSpend({ ...complete, completeness: { obligationsConfirmed: true } }).status, 'unavailable');
});
