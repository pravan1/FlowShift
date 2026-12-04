'use strict';
// Evaluate already-produced day-7 forecasts against observations. The caller
// remains responsible for supplying chronological, held-out cases.
function backtest(cases) {
  if (!Array.isArray(cases) || cases.length === 0 || cases.length > 10000) throw new TypeError('Provide one to 10,000 held-out cases.');
  let absoluteError = 0n, relativeError = 0, covered = 0, nearZero = 0;
  for (const item of cases) {
    const { forecastDate, targetDate, predictedCents, actualCents, p10Cents, p90Cents } = item || {};
    const date = value => { if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN; const time = Date.parse(`${value}T00:00:00Z`); return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? time : NaN; };
    const start = date(forecastDate), end = date(targetDate);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end - start !== 7 * 86400000) throw new TypeError('Every target must be exactly seven days after its forecast.');
    if (![predictedCents, actualCents, p10Cents, p90Cents].every(value => Number.isSafeInteger(value) && Math.abs(value) <= 10**12) || p10Cents > p90Cents) throw new TypeError('Invalid money values or interval.');
    const error = Math.abs(predictedCents - actualCents);
    absoluteError += BigInt(error); relativeError += error / Math.max(Math.abs(actualCents), 100000);
    if (Math.abs(actualCents) < 100000) nearZero++;
    if (actualCents >= p10Cents && actualCents <= p90Cents) covered++;
  }
  return { count: cases.length, meanAbsoluteErrorCents: Number((absoluteError + BigInt(Math.floor(cases.length / 2))) / BigInt(cases.length)), meanRelativeError: relativeError / cases.length,
    intervalCoverage: covered / cases.length, nearZeroCases: nearZero, denominatorFloorCents: 100000,
    limitation: 'Metrics describe only the supplied held-out cases and do not establish real-world calibration.' };
}
module.exports = { backtest };
