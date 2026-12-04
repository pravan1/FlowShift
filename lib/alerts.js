'use strict';
// Policy only. Delivery must be supplied by an authorized notification service.
function payrollAlert({ incidentId, fundingAt, observedAt, shortfallCents, prior }) {
  if (typeof incidentId !== 'string' || !incidentId || !Number.isSafeInteger(fundingAt) || !Number.isSafeInteger(observedAt) || !Number.isSafeInteger(shortfallCents) || shortfallCents < 0) throw new TypeError('Invalid payroll alert inputs.');
  if (shortfallCents === 0) return { incidentId, status: 'resolved', notify: false };
  const leadMs = fundingAt - observedAt;
  const urgency = leadMs <= 72 * 3600000 ? 'urgent' : 'upcoming';
  const changed = !prior || prior.status !== 'active' || prior.urgency !== urgency || prior.shortfallCents !== shortfallCents || prior.fundingAt !== fundingAt;
  return { incidentId, status: 'active', urgency, fundingAt, shortfallCents, firstKnownAt: prior?.firstKnownAt ?? observedAt, notify: changed,
    lockScreenText: 'A payroll funding issue needs your attention.' };
}
module.exports = { payrollAlert };
