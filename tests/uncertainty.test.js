'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { uncertainty } = require('../lib/uncertainty');
test('requires complete observed history instead of inventing a confidence band', () => {
  assert.equal(uncertainty({ historyComplete: false, historicalResidualsCents: [] }).status, 'unavailable');
  assert.equal(uncertainty({ historyComplete: true, historicalResidualsCents: Array(27).fill(1) }).status, 'unavailable');
});
test('reproduces uncalibrated bounds from a fixed seed and supplied history', () => {
  const input = { openingCents: 10000, historyComplete: true, historicalResidualsCents: Array.from({ length: 28 }, (_, i) => i % 2 ? 100 : -100), days: Array.from({ length: 14 }, (_, i) => ({ date: `day-${i}`, knownDeltaCents: -10 })), seed: 42 };
  const result = uncertainty(input); assert.deepEqual(result, uncertainty(input)); assert.equal(result.calibrated, false); assert.equal(result.forecast.length, 14); assert.ok(result.forecast[13].p10Cents <= result.forecast[13].p90Cents);
});
