'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { backtest } = require('../lib/backtest');
test('uses the documented near-zero denominator and reports interval coverage', () => {
  const result = backtest([{ forecastDate: '2026-04-01', targetDate: '2026-04-08', predictedCents: 1000, actualCents: 0, p10Cents: -100, p90Cents: 100 }]);
  assert.equal(result.meanAbsoluteErrorCents, 1000); assert.equal(result.meanRelativeError, .01); assert.equal(result.intervalCoverage, 1); assert.equal(result.nearZeroCases, 1);
});
test('rejects invalid dates and non-day-7 cases', () => {
  assert.throws(() => backtest([{ forecastDate: '2026-04-01', targetDate: '2026-04-02', predictedCents: 0, actualCents: 0, p10Cents: 0, p90Cents: 0 }]));
});
