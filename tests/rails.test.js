'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluateRail } = require('../lib/rails');
const terms = { rail: 'ACH', amountCents: 10000, initiatedAt: 110, arrivesAt: 120, deadlineAt: 120, now: 100, capability: { institutionEnabled: true, payeeEligible: true, verified: true, maxAmountCents: 10000, cutoffAt: 110 }, quote: { verified: true, rail: 'ACH', feeCents: 25, expiresAt: 111 } };
test('requires independent institution, payee, amount, cutoff and quote evidence', () => {
  assert.equal(evaluateRail(terms).eligible, true);
  assert.equal(evaluateRail({ ...terms, capability: { ...terms.capability, payeeEligible: false } }).eligible, false);
  assert.equal(evaluateRail({ ...terms, amountCents: 10001 }).eligible, false);
  assert.equal(evaluateRail({ ...terms, quote: { ...terms.quote, expiresAt: 110 } }).eligible, false);
  assert.equal(evaluateRail({ ...terms, arrivesAt: 121 }).eligible, false);
});
test('does not confuse merchant payout acceleration with payment rails', () => {
  assert.throws(() => evaluateRail({ ...terms, rail: 'PAYOUT' }));
});
