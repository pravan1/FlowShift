'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { payrollPreview } = require('../lib/payroll');
test('reports distinct funding shortfall and reserve gap for payroll date', () => {
  const result = payrollPreview([{ date: '2026-12-10', closingCents: 3000, minimumCents: -1000 }], [{ date: '2026-12-10', amountCents: -40000, category: 'payroll' }], 2000);
  assert.equal(result[0].shortfallCents, 1000); assert.equal(result[0].reserveGapCents, 3000);
});
test('keeps positive balance separate from a reserve breach', () => {
  const result = payrollPreview([{ date: '2026-12-10', closingCents: 1000, minimumCents: 1000 }], [{ date: '2026-12-10', amountCents: -40000, category: 'payroll' }], 2000);
  assert.equal(result[0].shortfallCents, 0); assert.equal(result[0].reserveGapCents, 1000);
});
