'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluatePreview } = require('../lib/autopilot');
const plan = { actions: [{ amountCents: 9900, feeCents: 100, eligible: true, newOrChangedPayee: false, quoteCurrent: true, instant: false }], rules: { approvalCeilingCents: 10000, aggregateCeilingCents: 10000, protectPayroll: true, requirePayeeApproval: true, instantOnlyWhenCheaper: true }, planVerified: true, dataFresh: true, reserveProtected: true, deadlinesMet: true };
test('inclusive limit includes fees and aggregate exposure', () => {
  assert.equal(evaluatePreview(plan).wouldApprove, true);
  assert.equal(evaluatePreview({ ...plan, actions: [{ ...plan.actions[0], feeCents: 101 }] }).wouldApprove, false);
  assert.equal(evaluatePreview({ ...plan, actions: [plan.actions[0], plan.actions[0]] }).wouldApprove, false);
});
test('unverified data, changed payees or unsafe instant choices block preview approval', () => {
  assert.equal(evaluatePreview({ ...plan, dataFresh: false }).wouldApprove, false);
  assert.equal(evaluatePreview({ ...plan, actions: [{ ...plan.actions[0], newOrChangedPayee: true }] }).wouldApprove, false);
  assert.equal(evaluatePreview({ ...plan, actions: [{ ...plan.actions[0], instant: true, cheaperThanSafeAlternative: false }] }).wouldApprove, false);
});
