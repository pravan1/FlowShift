'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { occurrences } = require('../lib/recurrence');
test('weekly and biweekly recurrence preserves calendar dates across DST', () => {
  assert.deepEqual(occurrences({ date: '2026-03-01', cadence: 'weekly' }, '2026-03-07', '2026-03-22'), ['2026-03-08', '2026-03-15', '2026-03-22']);
  assert.deepEqual(occurrences({ date: '2026-03-01', cadence: 'biweekly' }, '2026-03-07', '2026-03-22'), ['2026-03-15']);
});
test('monthly recurrence clamps short months but returns to the original day', () => {
  assert.deepEqual(occurrences({ date: '2024-01-31', cadence: 'monthly' }, '2024-02-01', '2024-04-30'), ['2024-02-29', '2024-03-31', '2024-04-30']);
});
test('reject invalid dates and cadence', () => {
  assert.throws(() => occurrences({ date: '2026-02-30', cadence: 'once' }, '2026-02-01', '2026-02-28'));
  assert.throws(() => occurrences({ date: '2026-01-01', cadence: 'other' }, '2026-02-01', '2026-02-28'));
});
