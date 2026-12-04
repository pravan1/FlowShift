'use strict';
const { parseCents } = require('./money');
const STATUS = { InstitutionPending: 'pending', BannoPending: 'pending', Reconciled: 'posted', NoReconciliation: 'posted' };
// Preserve provider identity and disclose ambiguity; cross-ID lineage is not guessed.
function normalizeTransactions(records, accountId) {
  if (!Array.isArray(records) || typeof accountId !== 'string' || !accountId) throw new TypeError('Invalid transaction input.');
  const events = new Map(), issues = new Set();
  for (const record of records) {
    if (!record || typeof record.id !== 'string' || !record.id || (record.accountId && record.accountId !== accountId)) { issues.add('invalid_identity'); continue; }
    if (record.currency !== 'USD') { issues.add('unsupported_or_missing_currency'); continue; }
    let amountCents; try { amountCents = parseCents(record.amount); } catch (_) { issues.add('invalid_amount'); continue; }
    const status = STATUS[record.pendingStatus];
    if (!status) { issues.add('unknown_status'); continue; }
    const updated = Date.parse(record.lastUpdated || '');
    const event = { id: record.id, accountId, amountCents, currency: 'USD', status, providerStatus: record.pendingStatus,
      datePosted: typeof record.datePosted === 'string' ? record.datePosted : null, lastUpdated: Number.isFinite(updated) ? new Date(updated).toISOString() : null };
    const previous = events.get(record.id);
    if (!previous) { events.set(record.id, event); continue; }
    if (JSON.stringify(previous) === JSON.stringify(event)) continue;
    const earlier = previous.lastUpdated && Date.parse(previous.lastUpdated), later = event.lastUpdated && Date.parse(event.lastUpdated);
    if (earlier === null || later === null || earlier === later) { issues.add('conflicting_duplicate'); continue; }
    const newest = later > earlier ? event : previous, oldest = later > earlier ? previous : event;
    if (oldest.status === 'posted' && newest.status === 'pending') { issues.add('status_regression'); events.set(record.id, oldest); continue; }
    events.set(record.id, newest);
  }
  if ([...events.values()].some(event => event.status === 'pending')) issues.add('pending_lineage_unverified');
  return { events: [...events.values()].sort((a, b) => a.id.localeCompare(b.id)), issues: [...issues].sort(), decisionReady: false };
}
module.exports = { normalizeTransactions };
