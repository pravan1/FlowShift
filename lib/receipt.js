'use strict';
function summarizeReceipt(plans) {
  if (!Array.isArray(plans)) throw new TypeError('Invalid plans.');
  let completed = 0, failed = 0, unknown = 0;
  for (const plan of plans) for (const action of plan.approval?.actions || []) {
    if (action.status === 'settled') completed++;
    else if (action.status === 'failed') failed++;
    else if (action.status === 'unknown') unknown++;
  }
  return { mode: 'simulation', status: 'no_attribution', grossBenefitCents: null, incrementalCostCents: null, netSavingsCents: null, completedActions: completed, failedActions: failed, unknownActions: unknown, entries: [] };
}
// Each benefit needs one counterfactual claim key and supporting provenance.
// Unverified or duplicate claims are rejected rather than counted twice.
function calculateSavings(entries, mode) {
  if (!Array.isArray(entries) || !['simulation', 'realized'].includes(mode)) throw new TypeError('Invalid receipt inputs.');
  const seen = new Set(); let gross = 0, costs = 0;
  for (const entry of entries) {
    if (!entry || entry.mode !== mode || !['benefit', 'cost'].includes(entry.kind) || !Number.isSafeInteger(entry.amountCents) || entry.amountCents < 0 || typeof entry.evidenceId !== 'string' || !entry.evidenceId || typeof entry.claimKey !== 'string' || !entry.claimKey || entry.verified !== true) throw new TypeError('Attribution requires verified evidence and a nonnegative amount.');
    const key = `${entry.kind}:${entry.claimKey}`;
    if (seen.has(key)) throw new Error('Duplicate attribution claim.');
    seen.add(key);
    if (entry.kind === 'benefit') gross += entry.amountCents; else costs += entry.amountCents;
    if (!Number.isSafeInteger(gross) || !Number.isSafeInteger(costs)) throw new RangeError('Savings overflow.');
  }
  return { mode, grossBenefitCents: gross, incrementalCostCents: costs, netSavingsCents: gross - costs, count: entries.length };
}
function csvCell(value) {
  let text = String(value ?? '');
  if (/^[\s\x00-\x1f]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}
function receiptCsv(plans) {
  const lines = [['Mode', 'Simulation ID', 'Status', 'Completed actions']];
  for (const plan of plans) lines.push(['simulation', plan.id, plan.status, String((plan.approval?.actions || []).filter(action => action.status === 'settled').length)]);
  return lines.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
module.exports = { summarizeReceipt, calculateSavings, receiptCsv, csvCell };
