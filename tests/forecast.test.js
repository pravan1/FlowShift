'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { forecast } = require('../lib/forecast');

test('14 calendar days include today across daylight saving changes', () => {
  const result = forecast({ openingCents: 10000, reserveCents: 1000, startDate: '2026-03-07', events: [], inputsComplete: true });
  assert.equal(result.days.length, 14);
  assert.equal(result.days[13].date, '2026-03-20');
  assert.equal(result.safeToSpendCents, 9000);
});
test('conservative intraday ordering catches an early debit before later credit', () => {
  const result = forecast({ openingCents: 10000, reserveCents: 2000, startDate: '2026-04-20', inputsComplete: true, events: [
    { id: 'credit', date: '2026-04-21', amountCents: 8000, confirmed: true },
    { id: 'payroll', date: '2026-04-21', amountCents: -9000, confirmed: true }
  ] });
  assert.equal(result.days[1].closingCents, 9000);
  assert.equal(result.minimumCents, 1000);
  assert.equal(result.safeToSpendCents, 0);
  assert.equal(result.reserveGapCents, 1000);
});
test('incomplete inputs are unavailable and duplicate or unconfirmed events are rejected', () => {
  assert.equal(forecast({ inputsComplete: false }).status, 'unavailable');
  const args = { openingCents: 0, reserveCents: 0, startDate: '2026-04-20', inputsComplete: true };
  assert.throws(() => forecast({ ...args, events: [{ id: 'x', date: '2026-04-20', amountCents: 1 }] }), /confirmed/);
  assert.throws(() => forecast({ ...args, events: Array(2).fill({ id: 'x', date: '2026-04-20', amountCents: 1, confirmed: true }) }), /unique/);
});
