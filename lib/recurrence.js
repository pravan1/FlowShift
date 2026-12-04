'use strict';
const CADENCES = ['once', 'weekly', 'biweekly', 'monthly'];
function parseDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new TypeError('Invalid date.');
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== value) throw new TypeError('Invalid date.');
  return date;
}
// Monthly repeats on the original day, clamped to the last day when necessary.
function occurrences(obligation, startDate, endDate) {
  const anchor = parseDate(obligation.date), start = parseDate(startDate), end = parseDate(endDate);
  if (!CADENCES.includes(obligation.cadence)) throw new TypeError('Unsupported cadence.');
  if (end < start) throw new TypeError('Invalid date range.');
  const results = [];
  if (obligation.cadence === 'once') return anchor >= start && anchor <= end ? [obligation.date] : [];
  if (obligation.cadence === 'monthly') {
    const originalDay = anchor.getUTCDate();
    const diff = (start.getUTCFullYear() - anchor.getUTCFullYear()) * 12 + start.getUTCMonth() - anchor.getUTCMonth();
    for (let i = Math.max(0, diff); ; i++) {
      const monthStart = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + i, 1));
      const lastDay = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 0)).getUTCDate();
      const date = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth(), Math.min(originalDay, lastDay)));
      if (date > end) break;
      if (date >= start && date >= anchor) results.push(date.toISOString().slice(0, 10));
    }
  } else {
    const step = (obligation.cadence === 'weekly' ? 7 : 14) * 86400000;
    const first = Math.max(0, Math.ceil((start - anchor) / step));
    for (let time = anchor.valueOf() + first * step; time <= end.valueOf(); time += step) results.push(new Date(time).toISOString().slice(0, 10));
  }
  return results;
}
module.exports = { CADENCES, occurrences };
