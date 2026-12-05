'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluateDraft } = require('../lib/assistant');

const inputs = { openingCents: 100000, startDate: '2026-12-05', events: [
  { id: 'payroll:2026-12-08', date: '2026-12-08', amountCents: -90000, category: 'payroll', confirmed: true },
  { id: 'bill:2026-12-08', date: '2026-12-08', amountCents: -50000, confirmed: true },
  { id: 'income:deposit:2026-12-09', date: '2026-12-09', amountCents: 80000, confirmed: true }
] };
const bill = { id: 'bill', name: 'Supplier', date: '2026-12-08', amountCents: 50000, cadence: 'once', category: 'supplier', latestMoveDate: '2026-12-10' };

test('assistant finds an improvement only within an explicitly allowed window', () => {
  const result = evaluateDraft({ inputs, obligations: [bill], reserveCents: 20000 });
  assert.equal(result.minimumCents, -40000);
  assert.equal(result.payrollRisk.shortfallCents, 40000);
  assert.equal(result.proposal.newDate, '2026-12-10');
  assert.equal(result.proposal.minimumCents, 10000);
  assert.equal(result.proposal.latestMoveDate, '2026-12-10');
});
test('assistant never invents flexibility or moves protected or recurring obligations', () => {
  for (const item of [{ ...bill, latestMoveDate: null }, { ...bill, category: 'payroll' }, { ...bill, managedExternally: true }, { ...bill, cadence: 'monthly' }, { ...bill, latestMoveDate: '2026-12-08' }]) {
    assert.equal(evaluateDraft({ inputs, obligations: [item], reserveCents: 20000 }).proposal, null);
  }
});
test('assistant does not propose changes when the draft has no gap', () => {
  assert.equal(evaluateDraft({ inputs: { ...inputs, openingCents: 300000 }, obligations: [bill], reserveCents: 20000 }).proposal, null);
});
