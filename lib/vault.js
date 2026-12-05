'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { planHash, approveSimulation, simulateAction, cancelAction, reconcileUnknown } = require('./simulator');

// Local development vault. A passphrase is never written to disk.
function createVault(filename, passphrase) {
  if (typeof passphrase !== 'string' || passphrase.length < 12) throw new Error('The local data passphrase must be at least 12 characters.');
  let salt, key, data;
  if (fs.existsSync(filename)) {
    try {
      const envelope = JSON.parse(fs.readFileSync(filename, 'utf8'));
      if (envelope.version !== 1) throw new Error('unsupported vault');
      salt = Buffer.from(envelope.salt, 'base64');
      const iv = Buffer.from(envelope.iv, 'base64'), tag = Buffer.from(envelope.tag, 'base64');
      if (salt.length !== 16 || iv.length !== 12 || tag.length !== 16) throw new Error('invalid vault');
      key = crypto.scryptSync(passphrase, salt, 32);
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      data = JSON.parse(Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext, 'base64')), decipher.final()]).toString('utf8'));
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('invalid vault');
    } catch (_) { throw new Error('Cannot open local data vault. Check the passphrase and vault file.'); }
  } else {
    salt = crypto.randomBytes(16); key = crypto.scryptSync(passphrase, salt, 32); data = {};
  }
  function persist(next) {
    const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(next), 'utf8'), cipher.final()]);
    const envelope = JSON.stringify({ version: 1, salt: salt.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ciphertext: ciphertext.toString('base64') });
    fs.mkdirSync(path.dirname(filename), { recursive: true, mode: 0o700 });
    const temporary = `${filename}.${crypto.randomBytes(12).toString('hex')}.tmp`;
    try { fs.writeFileSync(temporary, envelope, { mode: 0o600, flag: 'wx' }); fs.renameSync(temporary, filename); }
    finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
    data = next;
  }
  const scope = (userId, accountId) => JSON.stringify([userId, accountId]);
  function audit(next, key, type, detail) {
    const auditKey = `audit:${key}`;
    next[auditKey] ||= [];
    if (next[auditKey].length >= 10000) throw new Error('Audit capacity reached.');
    next[auditKey].push({ sequence: next[auditKey].length + 1, at: new Date().toISOString(), type, detail });
  }
  function sourceVersion(store, key) {
    return crypto.createHash('sha256').update(JSON.stringify({ obligations: store[key] || [], income: store[`income:${key}`] || [], rules: store[`rules:${key}`] || null })).digest('hex');
  }
  return {
    sourceVersion(userId, accountId) { return sourceVersion(data, scope(userId, accountId)); },
    list(userId, accountId) { return structuredClone(data[scope(userId, accountId)] || []); },
    listIncome(userId, accountId) { return structuredClone(data[`income:${scope(userId, accountId)}`] || []); },
    addIncome(userId, accountId, item) {
      const next = structuredClone(data), key = scope(userId, accountId), incomeKey = `income:${key}`;
      next[incomeKey] ||= [];
      if (next[incomeKey].length >= 100) throw new Error('Income limit reached.');
      next[incomeKey].push(item); audit(next, key, 'income.created', { id: item.id }); persist(next);
    },
    removeIncome(userId, accountId, id) {
      const next = structuredClone(data), key = scope(userId, accountId), items = next[`income:${key}`] || [];
      const index = items.findIndex(item => item.id === id);
      if (index < 0) return false;
      items.splice(index, 1); audit(next, key, 'income.removed', { id }); persist(next); return true;
    },
    add(userId, accountId, item) {
      const next = structuredClone(data), key = scope(userId, accountId);
      next[key] ||= [];
      if (next[key].length >= 100) throw new Error('The limit is 100 expenses per account.');
      next[key].push(item); audit(next, key, 'obligation.created', { id: item.id }); persist(next);
    },
    update(userId, accountId, id, changes) {
      const key = scope(userId, accountId), next = structuredClone(data), items = next[key] || [];
      const index = items.findIndex(item => item.id === id);
      if (index < 0) return null;
      items[index] = { ...changes, id }; audit(next, key, 'obligation.updated', { id }); persist(next);
      return structuredClone(items[index]);
    },
    remove(userId, accountId, id) {
      const next = structuredClone(data), items = next[scope(userId, accountId)] || [];
      const index = items.findIndex(item => item.id === id);
      if (index < 0) return false;
      items.splice(index, 1); audit(next, scope(userId, accountId), 'obligation.removed', { id }); persist(next); return true;
    },
    getRules(userId, accountId) {
      const key = `rules:${scope(userId, accountId)}`;
      return structuredClone({ version: 0, reserveCents: 0, approvalCeilingCents: 0, aggregateCeilingCents: 0, protectPayroll: true, instantOnlyWhenCheaper: true, requirePayeeApproval: true, ...(data[key] || {}) });
    },
    saveRules(userId, accountId, proposed, expectedVersion) {
      const key = scope(userId, accountId), rulesKey = `rules:${key}`, current = data[rulesKey];
      if ((current?.version || 0) !== expectedVersion) throw new Error('Rule version conflict.');
      const next = structuredClone(data);
      next[rulesKey] = { ...proposed, version: expectedVersion + 1, protectPayroll: true, requirePayeeApproval: true };
      audit(next, key, 'rules.updated', { version: expectedVersion + 1 });
      persist(next);
      return structuredClone(next[rulesKey]);
    },
    listPlans(userId, accountId) { return structuredClone(data[`plans:${scope(userId, accountId)}`] || []); },
    savePlan(userId, accountId, plan) {
      const key = scope(userId, accountId), next = structuredClone(data), plansKey = `plans:${key}`;
      if (plan.sourceVersion !== sourceVersion(data, key)) throw new Error('Plan inputs are stale.');
      next[plansKey] ||= [];
      if (next[plansKey].length >= 200) throw new Error('Plan limit reached.');
      const record = { id: crypto.randomUUID(), plan, planHash: planHash(plan), status: 'proposed', approval: null };
      next[plansKey].push(record); audit(next, key, 'simulation.proposed', { id: record.id, planHash: record.planHash }); persist(next);
      return structuredClone(record);
    },
    approvePlan(userId, accountId, planId, expectedHash, now) {
      const key = scope(userId, accountId), next = structuredClone(data), plans = next[`plans:${key}`] || [], record = plans.find(item => item.id === planId);
      if (!record) throw new Error('Plan not found.');
      const current = sourceVersion(data, key);
      if (!record.approval && record.plan.kind !== 'what-if-simulation-only') {
        const occupied = new Set(plans.filter(item => item.id !== planId && item.plan.kind !== 'what-if-simulation-only' && item.approval).flatMap(item => item.approval.actions.filter(action => ['scheduled', 'settled', 'unknown'].includes(action.status)).map(action => action.obligationId)));
        if (record.plan.actions.some(action => occupied.has(action.obligationId))) throw new Error('An obligation is already reserved by another simulation.');
      }
      const approval = approveSimulation({ plan: record.plan, expectedHash, expectedSourceVersion: record.plan.sourceVersion, currentSourceVersion: current, existingApproval: record.approval, now });
      if (record.approval) return structuredClone(record);
      record.approval = approval; record.status = 'approved';
      audit(next, key, 'simulation.approved', { id: planId, planHash: expectedHash }); persist(next);
      return structuredClone(record);
    },
    updateSimulation(userId, accountId, planId, actionId, outcome, now = Date.now()) {
      const key = scope(userId, accountId), next = structuredClone(data), record = (next[`plans:${key}`] || []).find(item => item.id === planId);
      if (!record?.approval) throw new Error('Approved simulation not found.');
      const previous = record.approval.actions.find(action => action.id === actionId);
      if (previous && (previous.status === outcome || (previous.reconciledFromUnknown && outcome === `reconcile_${previous.status}`))) return structuredClone(record);
      const reconciliation = outcome === 'reconcile_settled' || outcome === 'reconcile_failed';
      if (outcome !== 'cancelled' && !reconciliation && record.plan.sourceVersion !== sourceVersion(data, key)) throw new Error('Plan inputs are stale.');
      if (outcome !== 'cancelled' && !reconciliation && (!Number.isSafeInteger(now) || now >= record.plan.expiresAt)) throw new Error('Simulation plan expired.');
      record.approval = outcome === 'cancelled' ? cancelAction(record.approval, actionId) : reconciliation ? reconcileUnknown(record.approval, actionId, outcome.slice('reconcile_'.length)) : simulateAction(record.approval, actionId, outcome);
      record.status = record.approval.status;
      audit(next, key, 'simulation.action', { id: planId, actionId, outcome }); persist(next);
      return structuredClone(record);
    },
    appendAudit(userId, accountId, type, detail) {
      const next = structuredClone(data);
      audit(next, scope(userId, accountId), type, detail); persist(next);
    },
    listAudit(userId, accountId) { return structuredClone(data[`audit:${scope(userId, accountId)}`] || []); },
    getAssistant(userId, accountId) { return structuredClone({ enabled: false, chimeEnabled: true, ...(data[`assistant:${scope(userId, accountId)}`] || {}) }); },
    setAssistant(userId, accountId, enabled, chimeEnabled = true) {
      const next = structuredClone(data), key = scope(userId, accountId);
      next[`assistant:${key}`] = { enabled, chimeEnabled }; audit(next, key, 'assistant.settings', { enabled, chimeEnabled }); persist(next);
      return { enabled, chimeEnabled };
    },
    getAssistantObservation(userId, accountId) { return structuredClone(data[`assistant-observation:${scope(userId, accountId)}`] || null); },
    setAssistantObservation(userId, accountId, observation) {
      const next = structuredClone(data), key = scope(userId, accountId);
      next[`assistant-observation:${key}`] = observation; persist(next);
    },
    listInsights(userId, accountId) { return structuredClone(data[`insights:${scope(userId, accountId)}`] || []); },
    addInsight(userId, accountId, insight) {
      const next = structuredClone(data), key = scope(userId, accountId), insightsKey = `insights:${key}`;
      next[insightsKey] ||= [];
      if (next[insightsKey].some(item => item.id === insight.id)) return false;
      if (next[insightsKey].length >= 200) throw new Error('Insight limit reached.');
      next[insightsKey].push(insight); audit(next, key, 'insight.created', { id: insight.id }); persist(next); return true;
    },
    respondInsight(userId, accountId, id, status) {
      const next = structuredClone(data), key = scope(userId, accountId), insight = (next[`insights:${key}`] || []).find(item => item.id === id);
      if (!insight || insight.status !== 'pending') return null;
      insight.status = status; audit(next, key, 'insight.reviewed', { id, status }); persist(next); return structuredClone(insight);
    }
  };
}
module.exports = { createVault };
