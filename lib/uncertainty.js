'use strict';
// Historical residual bootstrap. Caller must remove confirmed events from history
// and enforce the chronological cutoff before supplying observations.
function uncertainty({ openingCents, days, historicalResidualsCents, historyComplete, seed = 1, paths = 501 }) {
  if (historyComplete !== true || !Array.isArray(historicalResidualsCents) || historicalResidualsCents.length < 28) return { status: 'unavailable', reason: 'At least 28 complete historical residual observations are required.' };
  if (!Number.isSafeInteger(openingCents) || !Number.isInteger(seed) || !Number.isInteger(paths) || paths < 101 || paths > 2001) throw new TypeError('Invalid model parameters.');
  if (!Array.isArray(days) || days.length !== 14 || historicalResidualsCents.length > 10000) throw new TypeError('Invalid model inputs.');
  if (historicalResidualsCents.some(value => !Number.isSafeInteger(value) || Math.abs(value) > 10**10)) throw new TypeError('Invalid residual.');
  for (const day of days) if (!day || !Number.isSafeInteger(day.knownDeltaCents) || Math.abs(day.knownDeltaCents) > 10**10) throw new TypeError('Invalid confirmed cash event.');
  let state = seed >>> 0;
  const randomIndex = length => { state = (state + 0x6d2b79f5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) % length; };
  const samples = days.map(() => []);
  for (let path = 0; path < paths; path++) {
    let balance = openingCents;
    for (let i = 0; i < days.length; i++) {
      balance += days[i].knownDeltaCents + historicalResidualsCents[randomIndex(historicalResidualsCents.length)];
      if (!Number.isSafeInteger(balance)) throw new RangeError('Balance overflow.');
      samples[i].push(balance);
    }
  }
  const residualSum = historicalResidualsCents.reduce((sum, value) => sum + value, 0);
  // Round half away from zero when expressing an average in whole cents.
  const meanResidual = Math.sign(residualSum) * Math.floor((Math.abs(residualSum) + historicalResidualsCents.length / 2) / historicalResidualsCents.length);
  let expected = openingCents;
  const forecast = days.map((day, i) => {
    expected += day.knownDeltaCents + meanResidual;
    if (!Number.isSafeInteger(expected)) throw new RangeError('Balance overflow.');
    const values = samples[i].sort((a, b) => a - b);
    return { date: day.date, expectedCents: expected, p10Cents: values[Math.floor((paths - 1) * .1)], p90Cents: values[Math.ceil((paths - 1) * .9)] };
  });
  return { status: 'available', forecast, model: 'historical-residual-bootstrap-v1', seed, paths, calibrated: false,
    assumptions: ['Uncalibrated historical residual bootstrap', 'Known events must be excluded from residual history', 'Intervals are pointwise and do not establish horizon-wide safety'] };
}
module.exports = { uncertainty };
