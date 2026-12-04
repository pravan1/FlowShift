'use strict';
const { parseCents } = require('./money');
const { occurrences } = require('./recurrence');

// Suggestions are never confirmations, and must not fund a safety decision.
function suggestRecurring(transactions, today) {
  if (!Array.isArray(transactions) || !/^\d{4}-\d{2}-\d{2}$/.test(today)) throw new TypeError('Invalid recurrence inputs.');
  const todayTime = Date.parse(`${today}T00:00:00Z`);
  if (!Number.isFinite(todayTime) || new Date(todayTime).toISOString().slice(0, 10) !== today) throw new TypeError('Invalid date.');
  const buckets = new Map();
  const seen = new Set();
  for (const transaction of transactions) {
    if (!transaction || typeof transaction.id !== 'string' || seen.has(transaction.id)) continue;
    seen.add(transaction.id);
    if (!['Reconciled', 'NoReconciliation'].includes(transaction.pendingStatus)) continue;
    if (transaction.currency !== 'USD') continue;
    const label = typeof transaction.merchant?.name === 'string' && transaction.merchant.name.trim() ? transaction.merchant.name.trim() : (typeof transaction.displayName === 'string' ? transaction.displayName.trim() : '');
    if (!label || label.length > 120) continue;
    const date = typeof transaction.datePosted === 'string' ? transaction.datePosted.slice(0, 10) : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const time = Date.parse(`${date}T00:00:00Z`);
    if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== date || time > todayTime || time < todayTime - 90 * 86400000) continue;
    let cents;
    try { cents = parseCents(transaction.amount); } catch (_) { continue; }
    if (cents === 0) continue;
    const key = JSON.stringify([label.toLowerCase().replace(/\s+/g, ' '), cents]);
    if (!buckets.has(key)) buckets.set(key, { name: label, amountCents: cents, entries: [] });
    buckets.get(key).entries.push({ time, date });
  }
  const suggestions = [];
  for (const item of buckets.values()) {
    const entries = item.entries.sort((a, b) => a.time - b.time);
    if (entries.length < 3 || new Set(entries.map(entry => entry.date)).size !== entries.length) continue;
    const gaps = entries.slice(1).map((entry, i) => (entry.time - entries[i].time) / 86400000);
    const cadence = gaps.every(gap => gap >= 6 && gap <= 8) ? 'weekly' : gaps.every(gap => gap >= 13 && gap <= 15) ? 'biweekly' : gaps.every(gap => gap >= 25 && gap <= 35) ? 'monthly' : null;
    if (!cadence) continue;
    const tomorrow = new Date(todayTime + 86400000).toISOString().slice(0, 10);
    const horizon = new Date(todayTime + 60 * 86400000).toISOString().slice(0, 10);
    const nextDate = occurrences({ date: entries.at(-1).date, cadence }, tomorrow, horizon)[0] || null;
    suggestions.push({ name: item.name, amountCents: item.amountCents, cadence, lastDate: entries.at(-1).date, nextDate, occurrences: entries.length,
      confidence: entries.length >= 4 ? 'medium' : 'low', confirmed: false });
  }
  return suggestions.sort((a, b) => a.name.localeCompare(b.name) || a.amountCents - b.amountCents);
}
module.exports = { suggestRecurring };
