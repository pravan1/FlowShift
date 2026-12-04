'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { summarizeReceipt, calculateSavings, csvCell } = require('../lib/receipt');
test('simulation outcomes do not become invented savings', () => {
  const result = summarizeReceipt([{ approval: { actions: [{ status: 'settled' }, { status: 'failed' }] } }]);
  assert.equal(result.completedActions, 1); assert.equal(result.failedActions, 1); assert.equal(result.netSavingsCents, null); assert.equal(result.mode, 'simulation');
});
test('spreadsheet formula prefixes and quotes are escaped', () => {
  assert.equal(csvCell(' =HYPERLINK("https://example.com")'), `"' =HYPERLINK(""https://example.com"")"`);
  assert.equal(csvCell('ordinary'), '"ordinary"');
});

test('net attribution subtracts costs and rejects duplicate or unverified claims', () => {
  const benefit = { mode: 'simulation', kind: 'benefit', amountCents: 3500, evidenceId: 'baseline-1', claimKey: 'avoided-fee-1', verified: true };
  const cost = { mode: 'simulation', kind: 'cost', amountCents: 1884, evidenceId: 'quote-1', claimKey: 'fee-1', verified: true };
  assert.equal(calculateSavings([benefit, cost], 'simulation').netSavingsCents, 1616);
  assert.throws(() => calculateSavings([benefit, benefit], 'simulation'), /Duplicate/);
  assert.throws(() => calculateSavings([{ ...benefit, verified: false }], 'simulation'), /evidence/);
  assert.equal(calculateSavings([{ ...cost, amountCents: 5000 }, benefit], 'simulation').netSavingsCents, -1500);
});
