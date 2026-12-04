'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseCents } = require('../lib/money');
test('parse money without floating point rounding', () => {
  assert.equal(parseCents('1.01'), 101);
  assert.equal(parseCents('-18.84'), -1884);
  assert.equal(parseCents('0.1'), 10);
  assert.equal(parseCents('14'), 1400);
});
test('reject untrusted or unsupported monetary formats and overflow', () => {
  for (const value of [1.2, '1.001', '1e2', '', 'USD 3', 'NaN']) assert.throws(() => parseCents(value));
  assert.throws(() => parseCents('90071992547410.00'), RangeError);
});
