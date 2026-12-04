'use strict';
const crypto = require('node:crypto');
function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
}
function planHash(plan) { return crypto.createHash('sha256').update(canonical(plan)).digest('hex'); }

// Only used after an authoritative server-side plan validation; never call a bank.
function approveSimulation({ plan, expectedHash, expectedSourceVersion, currentSourceVersion, existingApproval, now }) {
  if (!plan || !Array.isArray(plan.actions) || plan.actions.length === 0) throw new TypeError('Plan must contain actions.');
  if (existingApproval) {
    if (existingApproval.planHash === expectedHash) return existingApproval;
    throw new Error('A different plan was already approved.');
  }
  if (planHash(plan) !== expectedHash) throw new Error('Plan version changed.');
  if (typeof expectedSourceVersion !== 'string' || expectedSourceVersion !== currentSourceVersion || plan.sourceVersion !== currentSourceVersion) throw new Error('Plan inputs are stale.');
  if (!Number.isSafeInteger(now) || !Number.isSafeInteger(plan.expiresAt) || now >= plan.expiresAt) throw new Error('Plan expired.');
  const actionIds = new Set(), obligations = new Set();
  for (const action of plan.actions) {
    if (!action || typeof action.id !== 'string' || !action.id || actionIds.has(action.id) || typeof action.obligationId !== 'string' || !action.obligationId || obligations.has(action.obligationId)) throw new Error('Duplicate or invalid action.');
    if (!Number.isSafeInteger(action.amountCents) || action.amountCents <= 0 || !Number.isSafeInteger(action.feeCents) || action.feeCents < 0) throw new Error('Invalid action amount or fee.');
    if (!Array.isArray(action.dependsOn) || action.dependsOn.some(id => typeof id !== 'string' || !actionIds.has(id))) throw new Error('Dependencies must precede their actions.');
    actionIds.add(action.id); obligations.add(action.obligationId);
  }
  return { planHash: expectedHash, sourceVersion: currentSourceVersion, status: 'approved', approvedAt: now,
    actions: plan.actions.map(action => ({ ...action, status: 'scheduled' })) };
}
function simulateAction(approval, actionId, outcome) {
  if (!['settled', 'failed', 'unknown'].includes(outcome)) throw new Error('Unsupported simulated outcome.');
  const next = structuredClone(approval);
  const action = next.actions.find(item => item.id === actionId);
  if (!action) throw new Error('Action not found.');
  if (action.status !== 'scheduled') throw new Error('Action is not scheduled.');
  if (next.actions.some(item => ['failed', 'unknown', 'cancelled'].includes(item.status))) throw new Error('Simulation needs review after a failed, unknown, or cancelled action.');
  if (action.dependsOn.some(id => next.actions.find(item => item.id === id)?.status !== 'settled')) throw new Error('Dependency not settled.');
  action.status = outcome;
  next.status = next.actions.every(item => item.status === 'settled') ? 'completed' : next.actions.some(item => ['failed', 'unknown'].includes(item.status)) ? 'attention_required' : 'executing';
  return next;
}
function reconcileUnknown(approval, actionId, outcome) {
  if (!['settled', 'failed'].includes(outcome)) throw new Error('Invalid reconciliation outcome.');
  const next = structuredClone(approval), action = next.actions.find(item => item.id === actionId);
  if (!action || action.status !== 'unknown') throw new Error('Only unknown actions can be reconciled.');
  action.status = outcome; action.reconciledFromUnknown = true;
  next.status = next.actions.every(item => item.status === 'settled') ? 'completed' : next.actions.some(item => ['failed', 'unknown', 'cancelled'].includes(item.status)) ? 'attention_required' : 'executing';
  return next;
}
function cancelAction(approval, actionId) {
  const next = structuredClone(approval), action = next.actions.find(item => item.id === actionId);
  if (!action || action.status !== 'scheduled') throw new Error('Action cannot be cancelled.');
  action.status = 'cancelled'; next.status = 'attention_required'; return next;
}
module.exports = { planHash, approveSimulation, simulateAction, cancelAction, reconcileUnknown };
