'use strict';
// Verify supplied institution/payee/quote evidence. This module never queries
// a provider or assumes that a rail or merchant acceleration is available.
function evaluateRail({ rail, amountCents, initiatedAt, arrivesAt, deadlineAt, now, capability, quote }) {
  if (!['ACH', 'SAME_DAY_ACH', 'RTP', 'FEDNOW'].includes(rail) || !Number.isSafeInteger(amountCents) || amountCents <= 0 || ![initiatedAt, arrivesAt, deadlineAt, now].every(Number.isSafeInteger)) throw new TypeError('Invalid payment terms.');
  if (!capability || capability.institutionEnabled !== true || capability.payeeEligible !== true || capability.verified !== true || !Number.isSafeInteger(capability.maxAmountCents) || capability.maxAmountCents < amountCents) return { eligible: false, reason: 'Institution, payee, or amount eligibility is not verified.' };
  if (!quote || quote.verified !== true || quote.rail !== rail || !Number.isSafeInteger(quote.feeCents) || quote.feeCents < 0 || !Number.isSafeInteger(quote.expiresAt) || quote.expiresAt <= now || quote.expiresAt <= initiatedAt) return { eligible: false, reason: 'A current fee quote is required.' };
  if (initiatedAt < now || arrivesAt < initiatedAt || arrivesAt > deadlineAt) return { eligible: false, reason: 'The proposed timing misses the deadline.' };
  if (!Number.isSafeInteger(capability.cutoffAt) || initiatedAt > capability.cutoffAt) return { eligible: false, reason: 'The proposed initiation misses the verified cutoff.' };
  return { eligible: true, feeCents: quote.feeCents, arrivalAt: arrivesAt, quoteExpiresAt: quote.expiresAt };
}
module.exports = { evaluateRail };
