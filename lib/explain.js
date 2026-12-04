'use strict';
function usd(cents) {
  if (!Number.isSafeInteger(cents)) throw new TypeError('Amount must be integer cents.');
  const magnitude = Math.abs(cents);
  return `${cents < 0 ? '-' : ''}$${Math.floor(magnitude / 100).toLocaleString('en-US')}.${String(magnitude % 100).padStart(2, '0')}`;
}
function explainScenario({ originalDate, newDate, baselineMinimumCents, scenarioMinimumCents }) {
  if (typeof originalDate !== 'string' || typeof newDate !== 'string' || !Number.isSafeInteger(baselineMinimumCents) || !Number.isSafeInteger(scenarioMinimumCents)) throw new TypeError('Invalid scenario evidence.');
  const difference = scenarioMinimumCents - baselineMinimumCents;
  if (!Number.isSafeInteger(difference)) throw new RangeError('Amount out of range.');
  return `In this draft, moving the expense from ${originalDate} to ${newDate} changes the low point from ${usd(baselineMinimumCents)} to ${usd(scenarioMinimumCents)} (${usd(difference)}). This balance change is not savings; no payment was scheduled.`;
}
module.exports = { explainScenario, usd };
