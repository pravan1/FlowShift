'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { planHash, approveSimulation, simulateAction, cancelAction, reconcileUnknown } = require('../lib/simulator');
const plan = { sourceVersion: 'v1', expiresAt: 500, actions: [
  { id: 'a', obligationId: 'one', amountCents: 100, feeCents: 1, dependsOn: [] },
  { id: 'b', obligationId: 'two', amountCents: 200, feeCents: 0, dependsOn: ['a'] }
] };
function approve(overrides = {}) { return approveSimulation({ plan, expectedHash: planHash(plan), expectedSourceVersion: 'v1', currentSourceVersion: 'v1', now: 100, ...overrides }); }
test('approval binds exact plan and input version and is idempotent', () => {
  const first = approve(); assert.deepEqual(approve({ existingApproval: first }), first);
  assert.throws(() => approve({ currentSourceVersion: 'v2' }), /stale/);
  assert.throws(() => approve({ expectedHash: 'wrong' }), /changed/);
  assert.throws(() => approve({ now: 500 }), /expired/);
});
test('simulation stops dependencies after failure and prevents terminal cancellation', () => {
  const first = approve(); assert.throws(() => simulateAction(first, 'b', 'settled'), /Dependency/);
  const failed = simulateAction(first, 'a', 'failed'); assert.equal(failed.status, 'attention_required');
  assert.throws(() => simulateAction(failed, 'b', 'settled'), /review/);
  const unknown = simulateAction(first, 'a', 'unknown'); assert.throws(() => simulateAction(unknown, 'b', 'settled'), /review/);
  const cancelled = cancelAction(first, 'a'); assert.throws(() => simulateAction(cancelled, 'b', 'settled'), /review/);
  assert.throws(() => cancelAction(failed, 'a'), /cannot/);
  const settled = simulateAction(first, 'a', 'settled');
  assert.equal(simulateAction(settled, 'b', 'settled').status, 'completed');
});

test('unknown outcomes require explicit simulated reconciliation', () => {
  const unknown = simulateAction(approve(), 'a', 'unknown');
  assert.throws(() => simulateAction(unknown, 'a', 'settled'), /not scheduled/);
  const reconciled = reconcileUnknown(unknown, 'a', 'settled');
  assert.equal(reconciled.actions[0].reconciledFromUnknown, true);
  assert.equal(simulateAction(reconciled, 'b', 'settled').status, 'completed');
  assert.throws(() => reconcileUnknown(reconciled, 'a', 'failed'), /unknown/);
});
