'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { discountCandidate } = require('../lib/discount');
const base = { amountCents: 100000, discountBasisPoints: 200, earlyFeeCents: 300, regularFeeCents: 0, discountExpires: '2026-12-10', earlyArrival: '2026-12-09', termsConfirmed: true, safetyVerified: true };
test('recommends only positive net benefit with confirmed and safe terms', () => {
  const result = discountCandidate(base); assert.equal(result.discountCents, 2000); assert.equal(result.netBenefitCents, 1700); assert.equal(result.recommended, true);
  assert.equal(discountCandidate({ ...base, earlyFeeCents: 3000 }).recommended, false);
  assert.equal(discountCandidate({ ...base, termsConfirmed: false }).recommended, false);
  assert.equal(discountCandidate({ ...base, safetyVerified: false }).recommended, false);
  assert.equal(discountCandidate({ ...base, earlyArrival: '2026-12-11' }).recommended, false);
});
test('rounds discounts to cents and validates dates', () => {
  assert.equal(discountCandidate({ ...base, amountCents: 25, discountBasisPoints: 200, earlyFeeCents: 0 }).discountCents, 1);
  assert.throws(() => discountCandidate({ ...base, earlyArrival: '2026-02-30' }));
});
