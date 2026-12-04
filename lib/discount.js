'use strict';
function discountCandidate({ amountCents, discountBasisPoints, earlyFeeCents, regularFeeCents, discountExpires, earlyArrival, termsConfirmed, safetyVerified }) {
  const date = value => { if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false; const parsed = new Date(`${value}T00:00:00Z`); return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value; };
  if (termsConfirmed !== true || safetyVerified !== true) return { recommended: false, reason: 'Confirmed terms and verified safety are required.' };
  if (![amountCents, discountBasisPoints, earlyFeeCents, regularFeeCents].every(Number.isSafeInteger) || amountCents <= 0 || amountCents > 10**12 || discountBasisPoints < 0 || discountBasisPoints > 10000 || earlyFeeCents < 0 || regularFeeCents < 0 || earlyFeeCents > 10**12 || regularFeeCents > 10**12 || !date(discountExpires) || !date(earlyArrival)) throw new TypeError('Invalid confirmed discount terms.');
  if (earlyArrival > discountExpires) return { recommended: false, reason: 'Discount expires before arrival.' };
  const discountCents = Number((BigInt(amountCents) * BigInt(discountBasisPoints) + 5000n) / 10000n);
  const earlyCostCents = amountCents - discountCents + earlyFeeCents, regularCostCents = amountCents + regularFeeCents;
  if (!Number.isSafeInteger(earlyCostCents) || !Number.isSafeInteger(regularCostCents)) throw new RangeError('Cost exceeds safe range.');
  const netBenefitCents = regularCostCents - earlyCostCents;
  return { recommended: netBenefitCents > 0, discountCents, earlyCostCents, regularCostCents, netBenefitCents, discountExpires };
}
module.exports = { discountCandidate };
