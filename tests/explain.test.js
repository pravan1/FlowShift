'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { explainScenario } = require('../lib/explain');
test('explains exact draft values without claiming realized savings', () => {
  const text = explainScenario({ originalDate: '2026-04-21', newDate: '2026-04-24', baselineMinimumCents: -32300, scenarioMinimumCents: 283316 });
  assert.match(text, /-\$323\.00/); assert.match(text, /\$2,833\.16/); assert.match(text, /\$3,156\.16/); assert.match(text, /not savings/);
});
