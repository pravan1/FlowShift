'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { replayAutopilot } = require('../lib/replay');
const plan = { actions: [{ amountCents: 1000, feeCents: 0, eligible: true, newOrChangedPayee: false, quoteCurrent: true, instant: false }], rules: { approvalCeilingCents: 1000, aggregateCeilingCents: 1000, protectPayroll: true, requirePayeeApproval: true }, planVerified: true, dataFresh: true, reserveProtected: true, deadlinesMet: true };
test('historical replay uses only data and rules available at the decision time', () => {
  const result = replayAutopilot([{ id: 'one', decisionAt: 1000, dataAsOf: 900, rulesEffectiveAt: 800, plan }]);
  assert.equal(result.wouldApprove, 1); assert.equal(result.mode, 'historical_preview');
  assert.throws(() => replayAutopilot([{ id: 'one', decisionAt: 1000, dataAsOf: 1001, rulesEffectiveAt: 800, plan }]), /future/);
  assert.throws(() => replayAutopilot([{ id: 'one', decisionAt: 1000, dataAsOf: 900, rulesEffectiveAt: 1001, plan }]), /future/);
});
