'use strict';
// Internal gate. Its flags must come from verified provider mapping and trusted
// server-side reconciliation, never directly from client input.
function safeToSpend({ snapshot, now, reserveCents, conservativeCheckpoints, completeness }) {
  const reasons = [];
  if (!snapshot || snapshot.currency !== 'USD' || snapshot.accountType !== 'Deposit' || snapshot.accountSubType !== 'Checking') reasons.push('A verified USD checking account is required.');
  if (!snapshot || snapshot.permissionVerified !== true || snapshot.excludesCredit !== true || snapshot.pendingReconciled !== true || !Number.isSafeInteger(snapshot.availableCents)) reasons.push('Bank balance mapping or authorization is incomplete.');
  const asOf = snapshot && Date.parse(snapshot.asOf || '');
  if (!Number.isSafeInteger(now) || !Number.isFinite(asOf) || now - asOf < -60000 || now - asOf > 15 * 60 * 1000) reasons.push('The bank snapshot is stale or has an invalid timestamp.');
  if (!completeness || completeness.obligationsConfirmed !== true || completeness.coverageVerified !== true || completeness.forecastValid !== true || completeness.fundingCheckpointsVerified !== true) reasons.push('Critical forecast inputs are incomplete.');
  if (!Number.isSafeInteger(reserveCents) || reserveCents < 0) reasons.push('Reserve is invalid.');
  if (!Array.isArray(conservativeCheckpoints) || conservativeCheckpoints.length < 14 || conservativeCheckpoints.length > 2048 || conservativeCheckpoints.some(value => !Number.isSafeInteger(value))) reasons.push('Conservative checkpoints are incomplete.');
  if (reasons.length) return { status: 'unavailable', reasons };
  const minimumCents = Math.min(snapshot.availableCents, ...conservativeCheckpoints);
  const headroom = minimumCents - reserveCents;
  if (!Number.isSafeInteger(headroom)) return { status: 'unavailable', reasons: ['Balance is out of range.'] };
  return { status: 'available', safeToSpendCents: Math.max(0, headroom), reserveGapCents: Math.max(0, -headroom), minimumCents };
}
module.exports = { safeToSpend };
