'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { payrollAlert } = require('../lib/alerts');
test('deduplicates unchanged risks and escalates when they enter the 72-hour window', () => {
  const first = payrollAlert({ incidentId: 'payroll-1', fundingAt: 100 * 3600000, observedAt: 0, shortfallCents: 500 });
  assert.equal(first.urgency, 'upcoming'); assert.equal(first.notify, true); assert.doesNotMatch(first.lockScreenText, /500/);
  const same = payrollAlert({ incidentId: 'payroll-1', fundingAt: 100 * 3600000, observedAt: 1, shortfallCents: 500, prior: first }); assert.equal(same.notify, false);
  const urgent = payrollAlert({ incidentId: 'payroll-1', fundingAt: 100 * 3600000, observedAt: 28 * 3600000, shortfallCents: 500, prior: first }); assert.equal(urgent.urgency, 'urgent'); assert.equal(urgent.notify, true);
});
