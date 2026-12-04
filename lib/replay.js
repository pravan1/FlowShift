'use strict';
const { evaluatePreview } = require('./autopilot');
// Inputs must be historical, versioned server-side snapshots, not user claims.
function replayAutopilot(cases) {
  if (!Array.isArray(cases) || cases.length > 10000) throw new TypeError('Invalid replay cases.');
  const results = cases.map(item => {
    if (!item || typeof item.id !== 'string' || !item.id || !Number.isSafeInteger(item.decisionAt) || !Number.isSafeInteger(item.dataAsOf) || !Number.isSafeInteger(item.rulesEffectiveAt)) throw new TypeError('Replay needs versioned timestamps.');
    if (item.dataAsOf > item.decisionAt || item.rulesEffectiveAt > item.decisionAt) throw new Error('Replay cannot use information from the future.');
    return { id: item.id, decisionAt: item.decisionAt, ...evaluatePreview(item.plan) };
  });
  return { mode: 'historical_preview', total: results.length, wouldApprove: results.filter(result => result.wouldApprove).length, results };
}
module.exports = { replayAutopilot };
